import crypto from "crypto";
import { z } from "zod";
import { FormResponse, PolicyDocument, Post, QuickLink } from "../../models/Content";
import { readFile, saveFile } from "../../services/storageService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { getViewerEmployeeKey, isAdminOrHr, resolveStoredFile } from "../../utils/identity";

async function actorKey(user?: { id: string; employeeId?: string; email: string }): Promise<string> {
  return (await getViewerEmployeeKey(user)) ?? user?.id ?? "unknown";
}

/* ── Quick Links ── */
export const listQuickLinks = asyncHandler(async (req, res) => {
  const filter = req.query.includeInactive === "true" ? {} : { active: true };
  const data = await QuickLink.find(filter).sort({ sort: 1, createdAt: 1 });
  res.json({ succeeded: true, data });
});

export const createQuickLink = asyncHandler(async (req, res) => {
  const title = String(req.body?.title ?? "").trim();
  const kind = String(req.body?.kind ?? "link") as "link" | "form" | "file";
  const url = req.body?.url ? String(req.body.url).trim() : undefined;
  const sort = Number(req.body?.sort ?? 0);
  if (!title) throw new ApiError(400, "Title is required.", "VALIDATION_ERROR");

  let fileRef;
  if (kind === "file") {
    if (req.file) {
      fileRef = await saveFile({
        folder: "quick-links",
        fileName: req.file.originalname || `${title}.pdf`,
        mimeType: req.file.mimetype || "application/pdf",
        buffer: req.file.buffer,
      });
    } else if (req.body?.fileId) {
      fileRef = await resolveStoredFile(String(req.body.fileId));
    } else {
      throw new ApiError(400, "Upload a file or provide fileId for quick link type 'file'.", "MISSING_FILE");
    }
  } else if (!url) {
    throw new ApiError(400, "URL is required.", "VALIDATION_ERROR");
  }

  const doc = await QuickLink.create({ title, kind, url, file: fileRef, sort, createdBy: req.user?.email });
  res.status(201).json({ succeeded: true, data: doc });
});

export const updateQuickLink = asyncHandler(async (req, res) => {
  const b = req.body ?? {};
  const $set: Record<string, unknown> = {};
  if (b.title !== undefined) $set.title = String(b.title).trim();
  if (b.kind !== undefined) $set.kind = b.kind;
  if (b.url !== undefined) $set.url = b.url ? String(b.url).trim() : undefined;
  if (b.sort !== undefined) $set.sort = Number(b.sort);
  if (b.active !== undefined) $set.active = Boolean(b.active);
  if (b.fileId !== undefined) $set.file = b.fileId ? await resolveStoredFile(String(b.fileId)) : undefined;
  const doc = await QuickLink.findOneAndUpdate({ externalId: String(req.params.id) }, { $set }, { returnDocument: "after" });
  if (!doc) throw new ApiError(404, "Quick link not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: doc });
});

export const deleteQuickLink = asyncHandler(async (req, res) => {
  await QuickLink.updateOne({ externalId: String(req.params.id) }, { $set: { active: false } });
  res.json({ succeeded: true });
});

export const downloadQuickLinkFile = asyncHandler(async (req, res) => {
  const doc = await QuickLink.findOne({ externalId: String(req.params.id) });
  if (!doc?.file) throw new ApiError(404, "File not found.", "NOT_FOUND");
  const bytes = await readFile(doc.file);
  res.setHeader("Content-Type", doc.file.mimeType);
  res.setHeader("Content-Disposition", `inline; filename="${doc.file.fileName.replace(/"/g, "")}"`);
  res.send(bytes);
});

/* ── Home Feed Posts ── */
export const listPosts = asyncHandler(async (req, res) => {
  const filter = req.query.includeInactive === "true" ? {} : { deletedAt: { $exists: false } };
  const data = await Post.find(filter).sort({ createdAt: -1 }).limit(Math.min(500, Number(req.query.limit) || 200));
  res.json({ succeeded: true, data });
});

export const createPost = asyncHandler(async (req, res) => {
  const input = z
    .object({
      kind: z.enum(["post", "poll", "praise", "announcement"]),
      body: z.string().min(1),
      department: z.string().optional(),
      payload: z.record(z.string(), z.unknown()).default({}),
      expiresOn: z.string().optional(),
    })
    .parse(req.body ?? {});
  if (input.kind === "announcement" && !isAdminOrHr(req.user)) {
    throw new ApiError(403, "Only HR/admins can post announcements.", "FORBIDDEN");
  }
  const doc = await Post.create({
    ...input,
    authorId: await actorKey(req.user),
    authorName: req.user?.name ?? "User",
  });
  res.status(201).json({ succeeded: true, data: doc });
});

export const togglePostLike = asyncHandler(async (req, res) => {
  const post = await Post.findOne({ externalId: String(req.params.id), deletedAt: { $exists: false } });
  if (!post) throw new ApiError(404, "Post not found.", "NOT_FOUND");
  const me = await actorKey(req.user);
  const idx = post.likes.indexOf(me);
  if (idx >= 0) post.likes.splice(idx, 1);
  else post.likes.push(me);
  await post.save();
  res.json({ succeeded: true, likes: post.likes.length, liked: idx < 0 });
});

export const commentOnPost = asyncHandler(async (req, res) => {
  const { body } = z.object({ body: z.string().min(1).max(2000) }).parse(req.body ?? {});
  const post = await Post.findOne({ externalId: String(req.params.id), deletedAt: { $exists: false } });
  if (!post) throw new ApiError(404, "Post not found.", "NOT_FOUND");
  post.comments.push({ id: crypto.randomUUID(), authorId: await actorKey(req.user), authorName: req.user?.name ?? "User", body, at: new Date() });
  await post.save();
  res.status(201).json({ succeeded: true, data: post.comments[post.comments.length - 1] });
});

export const voteOnPoll = asyncHandler(async (req, res) => {
  const { option } = z.object({ option: z.number().int().min(0) }).parse(req.body ?? {});
  const post = await Post.findOne({ externalId: String(req.params.id), kind: "poll", deletedAt: { $exists: false } });
  if (!post) throw new ApiError(404, "Poll not found.", "NOT_FOUND");
  const me = await actorKey(req.user);
  const existing = post.votes.find((v) => v.userId === me);
  if (existing) existing.option = option;
  else post.votes.push({ userId: me, option });
  await post.save();
  res.json({ succeeded: true, votes: post.votes });
});

export const deletePost = asyncHandler(async (req, res) => {
  const post = await Post.findOne({ externalId: String(req.params.id) });
  if (!post) throw new ApiError(404, "Post not found.", "NOT_FOUND");
  const me = await actorKey(req.user);
  if (post.authorId !== me && !isAdminOrHr(req.user)) {
    throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }
  post.deletedAt = new Date();
  await post.save();
  res.json({ succeeded: true });
});

/* ── Policy Documents & Acknowledgements ── */
export const listPolicyDocuments = asyncHandler(async (req, res) => {
  const filter = req.query.includeInactive === "true" ? {} : { active: true };
  const data = await PolicyDocument.find(filter).sort({ category: 1, title: 1 });
  res.json({ succeeded: true, data });
});

export const createPolicyDocument = asyncHandler(async (req, res) => {
  const title = String(req.body?.title ?? "").trim();
  if (!title) throw new ApiError(400, "Title is required.", "VALIDATION_ERROR");
  let file;
  if (req.file) {
    file = await saveFile({
      folder: "policies",
      fileName: req.file.originalname || `${title}.pdf`,
      mimeType: req.file.mimetype || "application/pdf",
      buffer: req.file.buffer,
    });
  } else if (req.body?.fileId) {
    file = await resolveStoredFile(String(req.body.fileId));
  } else {
    throw new ApiError(400, "Upload a document in the 'file' field or pass 'fileId'.", "MISSING_FILE");
  }
  const doc = await PolicyDocument.create({
    title,
    category: String(req.body?.category ?? "Policies"),
    description: req.body?.description ? String(req.body.description) : undefined,
    requiresAck: String(req.body?.requiresAck) === "true" || req.body?.requiresAck === true,
    file,
    publishedBy: req.user?.email,
  });
  res.status(201).json({ succeeded: true, data: doc });
});

export const updatePolicyDocument = asyncHandler(async (req, res) => {
  const b = req.body ?? {};
  const $set: Record<string, unknown> = {};
  if (b.title !== undefined) $set.title = String(b.title).trim();
  if (b.category !== undefined) $set.category = String(b.category);
  if (b.description !== undefined) $set.description = b.description ? String(b.description) : undefined;
  if (b.requiresAck !== undefined) $set.requiresAck = Boolean(b.requiresAck);
  if (b.active !== undefined) $set.active = Boolean(b.active);
  if (b.fileId) $set.file = await resolveStoredFile(String(b.fileId));
  const doc = await PolicyDocument.findOneAndUpdate({ externalId: String(req.params.id) }, { $set }, { returnDocument: "after" });
  if (!doc) throw new ApiError(404, "Document not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: doc });
});

export const acknowledgePolicyDocument = asyncHandler(async (req, res) => {
  const doc = await PolicyDocument.findOne({ externalId: String(req.params.id), active: true });
  if (!doc) throw new ApiError(404, "Document not found.", "NOT_FOUND");
  const me = await actorKey(req.user);
  if (!doc.acks.some((a) => a.employeeId === me)) {
    doc.acks.push({ employeeId: me, email: req.user?.email, at: new Date() });
    await doc.save();
  }
  res.json({ succeeded: true, ackedCount: doc.acks.length });
});

export const downloadPolicyDocument = asyncHandler(async (req, res) => {
  const doc = await PolicyDocument.findOne({ externalId: String(req.params.id), active: true });
  if (!doc) throw new ApiError(404, "Document not found.", "NOT_FOUND");
  const bytes = await readFile(doc.file);
  res.setHeader("Content-Type", doc.file.mimeType);
  res.setHeader("Content-Disposition", `inline; filename="${doc.file.fileName.replace(/"/g, "")}"`);
  res.send(bytes);
});

/* ── Forms (Feedback Box + Finance Helpdesk) ── */
export const submitFormResponse = asyncHandler(async (req, res) => {
  const form = String(req.params.form);
  if (form !== "feedback" && form !== "finance") {
    throw new ApiError(400, "Unknown form type.", "INVALID_FORM");
  }
  const anonymous = form === "feedback" && (req.body?.anonymous === "true" || req.body?.anonymous === true);
  const rawData = typeof req.body?.data === "string" ? JSON.parse(req.body.data) : (req.body?.data ?? req.body ?? {});
  let fileRef;
  if (req.file) {
    fileRef = await saveFile({
      folder: `forms/${form}`,
      fileName: req.file.originalname || "attachment",
      mimeType: req.file.mimetype || "application/octet-stream",
      buffer: req.file.buffer,
    });
  } else if (req.body?.fileId) {
    fileRef = await resolveStoredFile(String(req.body.fileId));
  }
  const doc = await FormResponse.create({
    form,
    employeeId: anonymous ? undefined : await actorKey(req.user),
    data: rawData,
    file: fileRef,
  });
  res.status(201).json({ succeeded: true, data: doc });
});

export const listFormResponses = asyncHandler(async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (req.query.form === "feedback" || req.query.form === "finance") filter.form = req.query.form;
  if (req.query.status === "new" || req.query.status === "resolved") filter.status = req.query.status;
  const data = await FormResponse.find(filter).sort({ createdAt: -1 }).limit(500);
  res.json({ succeeded: true, data });
});

export const resolveFormResponse = asyncHandler(async (req, res) => {
  const { reply, status } = z.object({ reply: z.string().optional(), status: z.enum(["new", "resolved"]).default("resolved") }).parse(req.body ?? {});
  const doc = await FormResponse.findOneAndUpdate(
    { externalId: String(req.params.id) },
    { status, reply, resolvedBy: req.user?.email, resolvedAt: status === "resolved" ? new Date() : undefined },
    { returnDocument: "after" }
  );
  if (!doc) throw new ApiError(404, "Form response not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: doc });
});
