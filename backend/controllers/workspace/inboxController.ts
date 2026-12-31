import { z } from "zod";
import { Activity, InboxItem, Notification } from "../../models/Inbox";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { getViewerEmployeeKey, getVisibleEmployeeKeys, isAdminOrHr, isSafeInternalLink } from "../../utils/identity";

const createInboxSchema = z.object({
  kind: z.string().min(1).max(64),
  title: z.string().min(1).max(300),
  body: z.string().max(4000).nullable().optional(),
  assigneeId: z.string().nullable().optional(),
  assigneeRole: z.enum(["employee", "hr", "admin"]).nullable().optional(),
  subjectId: z.string().nullable().optional(),
  link: z.string().max(500).nullable().optional(),
  dedupeKey: z.string().max(200).nullable().optional(),
});

const closeKeySchema = z.object({
  dedupeKey: z.string().min(1).max(200).optional(),
  status: z.enum(["done", "dismissed"]).optional(),
  note: z.string().max(1000).nullable().optional(),
});

const notificationsSchema = z.object({
  recipients: z.array(z.string().min(1)).max(100),
  title: z.string().min(1).max(300),
  body: z.string().max(2000).nullable().optional(),
  link: z.string().max(500).nullable().optional(),
  ref: z.string().max(200).nullable().optional(),
});

const activitySchema = z.object({
  ref: z.string().min(1).max(200),
  actorId: z.string().nullable().optional(),
  actorLabel: z.string().max(120).optional(),
  action: z.string().min(1).max(200),
  note: z.string().max(2000).nullable().optional(),
});

export const listInbox = asyncHandler(async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : "pending";
  const empKey = await getViewerEmployeeKey(req.user);
  const isPrivileged = isAdminOrHr(req.user);

  const filter: Record<string, unknown> = status === "all" ? {} : { status };
  if (!isPrivileged) {
    filter.$or = [...(empKey ? [{ assigneeId: empKey }] : []), { assigneeRole: req.user?.role }];
  } else if (req.query.mine === "true" && empKey) {
    filter.$or = [{ assigneeId: empKey }, { assigneeRole: req.user?.role }, { assigneeRole: "hr" }, { assigneeRole: "admin" }];
  }

  const data = await InboxItem.find(filter).sort({ createdAt: -1 }).limit(200);
  res.json({ succeeded: true, data });
});

export const closeInboxItem = asyncHandler(async (req, res) => {
  const { status, note } = z.object({ status: z.enum(["done", "dismissed"]).default("done"), note: z.string().max(1000).optional() }).parse(req.body ?? {});
  const item = await InboxItem.findOne({ externalId: String(req.params.id) });
  if (!item) throw new ApiError(404, "Inbox item not found.", "NOT_FOUND");
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    const assignedToMe = Boolean(me && item.assigneeId === me) || (!item.assigneeId && item.assigneeRole === req.user?.role);
    if (!assignedToMe) throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }
  item.status = status;
  item.closedAt = new Date();
  item.closedBy = req.user?.email;
  item.closeNote = note;
  await item.save();
  res.json({ succeeded: true, data: item });
});

export const listNotifications = asyncHandler(async (req, res) => {
  const empKey = await getViewerEmployeeKey(req.user);
  if (!empKey) return res.json({ succeeded: true, data: [], unreadCount: 0 });
  const data = await Notification.find({ recipientId: empKey }).sort({ createdAt: -1 }).limit(100);
  const unreadCount = data.filter((n) => !n.readAt).length;
  res.json({ succeeded: true, data, unreadCount });
});

export const markNotificationsRead = asyncHandler(async (req, res) => {
  const empKey = await getViewerEmployeeKey(req.user);
  if (!empKey) return res.json({ succeeded: true, modified: 0 });
  const id = req.body?.id ? String(req.body.id) : null;
  const filter = id ? { recipientId: empKey, externalId: id } : { recipientId: empKey, readAt: { $exists: false } };
  const result = await Notification.updateMany(filter, { $set: { readAt: new Date() } });
  res.json({ succeeded: true, modified: result.modifiedCount });
});

export const listActivity = asyncHandler(async (req, res) => {
  const ref = req.params.ref ? String(req.params.ref) : typeof req.query.ref === "string" ? req.query.ref : undefined;
  const filter = ref ? { ref } : {};
  const data = await Activity.find(filter).sort({ at: 1 }).limit(1000);
  res.json({ succeeded: true, data });
});

export const createInboxItem = asyncHandler(async (req, res) => {
  const input = createInboxSchema.parse(req.body ?? {});
  if (!isSafeInternalLink(input.link)) {
    throw new ApiError(400, "Inbox link must be a relative internal path.", "INVALID_LINK");
  }
  const payload = {
    kind: input.kind,
    title: input.title,
    body: input.body ?? undefined,
    assigneeId: input.assigneeId || undefined,
    assigneeRole: input.assigneeRole || undefined,
    subjectId: input.subjectId || undefined,
    link: input.link ?? undefined,
    dedupeKey: input.dedupeKey ?? undefined,
    status: "pending" as const,
  };
  const doc = input.dedupeKey
    ? await InboxItem.findOneAndUpdate({ dedupeKey: input.dedupeKey }, { $setOnInsert: payload }, { upsert: true, returnDocument: "after" })
    : await InboxItem.create(payload);
  res.status(201).json({ succeeded: true, data: doc });
});

export const closeInboxByKey = asyncHandler(async (req, res) => {
  const { dedupeKey, status, note } = closeKeySchema.parse(req.body ?? {});
  if (dedupeKey) {
    const { isAdmin, me, keys } = await getVisibleEmployeeKeys(req.user);
    const filter: Record<string, unknown> = { dedupeKey, status: "pending" };
    if (!isAdmin) {
      const or: Record<string, unknown>[] = [];
      if (me) or.push({ assigneeId: me });
      if (keys?.length) or.push({ subjectId: { $in: keys } });
      if (req.user?.role) or.push({ assigneeId: null, assigneeRole: req.user.role });
      if (!or.length) return res.json({ succeeded: true });
      filter.$or = or;
    }
    await InboxItem.updateMany(filter, {
      $set: { status: status ?? "done", closedAt: new Date(), closedBy: me ?? req.user?.email, closeNote: note ?? undefined },
    });
  }
  res.json({ succeeded: true });
});

export const reopenInboxByKey = asyncHandler(async (req, res) => {
  const { dedupeKey } = closeKeySchema.parse(req.body ?? {});
  if (dedupeKey) {
    const { isAdmin, me, keys } = await getVisibleEmployeeKeys(req.user);
    const filter: Record<string, unknown> = { dedupeKey };
    if (!isAdmin) {
      const or: Record<string, unknown>[] = [];
      if (me) or.push({ assigneeId: me });
      if (keys?.length) or.push({ subjectId: { $in: keys } });
      if (!or.length) return res.json({ succeeded: true });
      filter.$or = or;
    }
    await InboxItem.updateMany(filter, { $set: { status: "pending" }, $unset: { closedAt: 1, closedBy: 1, closeNote: 1 } });
  }
  res.json({ succeeded: true });
});

export const reassignInbox = asyncHandler(async (req, res) => {
  const { fromAssigneeId, toAssigneeId, subjectIds } = req.body ?? {};
  if (fromAssigneeId && toAssigneeId && Array.isArray(subjectIds) && subjectIds.length) {
    await InboxItem.updateMany(
      { status: "pending", assigneeId: String(fromAssigneeId), subjectId: { $in: subjectIds.map(String) } },
      { $set: { assigneeId: String(toAssigneeId) } }
    );
  }
  res.json({ succeeded: true });
});

export const createNotifications = asyncHandler(async (req, res) => {
  const input = notificationsSchema.parse(req.body ?? {});
  if (!isSafeInternalLink(input.link)) {
    throw new ApiError(400, "Notification link must be a relative internal path.", "INVALID_LINK");
  }
  const recipients = [...new Set(input.recipients.filter(Boolean))];
  if (recipients.length) {
    await Notification.insertMany(
      recipients.map((recipientId) => ({
        recipientId,
        title: input.title,
        body: input.body ?? undefined,
        link: input.link ?? undefined,
        ref: input.ref ?? undefined,
      }))
    );
  }
  res.status(201).json({ succeeded: true });
});

export const createActivity = asyncHandler(async (req, res) => {
  const input = activitySchema.parse(req.body ?? {});
  const isAdmin = isAdminOrHr(req.user);
  const empKey = await getViewerEmployeeKey(req.user);
  const actorId = isAdmin ? (input.actorId === null ? undefined : (input.actorId ?? empKey ?? undefined)) : (empKey ?? undefined);
  const actorLabel = isAdmin ? (input.actorLabel ?? req.user?.name ?? "System") : (req.user?.name ?? "User");
  const doc = await Activity.create({
    ref: input.ref,
    actorId,
    actorLabel,
    action: input.action,
    note: input.note ?? undefined,
    at: new Date(),
  });
  res.status(201).json({ succeeded: true, data: doc });
});
