import { Employee } from "../../models/Employee";
import { StoredFileDoc, type IStoredFileDoc } from "../../models/FileStore";
import { Application, Job } from "../../models/Hire";
import { Candidate, OnboardingTask } from "../../models/Onboarding";
import { AttendanceRequest } from "../../models/TimeConfig";
import { readFile, saveFile } from "../../services/storageService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { getViewerEmployeeKey, isAdminOrHr, isOnHiringTeam, type AuthUserRef } from "../../utils/identity";

async function assertCanReadFile(doc: IStoredFileDoc, user?: AuthUserRef): Promise<void> {
  if (isAdminOrHr(user)) return;
  const me = await getViewerEmployeeKey(user);

  const attReq = await AttendanceRequest.findOne({ "payload.fileId": doc.externalId }).lean();
  if (attReq) {
    if (attReq.kekaEmployeeId === me) return;
    const owner = await Employee.findOne({ kekaEmployeeId: attReq.kekaEmployeeId }).select({ reportsTo: 1 }).lean();
    if (me && owner?.reportsTo?.id === me) return;
    throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }

  const appDoc = await Application.findOne({
    $or: [{ "resume.fileId": doc.externalId }, { "resume.key": doc.storage.key }],
  }).lean();
  if (appDoc) {
    const job = await Job.findOne({ externalId: appDoc.jobId }).lean();
    if (isOnHiringTeam(job, me) || (me && appDoc.referredBy === me)) return;
    throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }

  const candidateDoc = await Candidate.findOne({
    $or: [{ "docs.file.fileId": doc.externalId }, { "docs.file.key": doc.storage.key }],
  }).lean();
  if (candidateDoc) {
    throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }

  const onbTask = await OnboardingTask.findOne({
    $or: [{ "file.fileId": doc.externalId }, { "file.key": doc.storage.key }],
  }).lean();
  if (onbTask) {
    if (me && (onbTask.kekaEmployeeId === me || onbTask.assigneeId === me)) return;
    const owner = await Employee.findOne({ kekaEmployeeId: onbTask.kekaEmployeeId }).select({ reportsTo: 1 }).lean();
    if (me && owner?.reportsTo?.id === me) return;
    throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }
}

export const uploadFile = asyncHandler(async (req, res) => {
  const file = req.file;
  if (!file) throw new ApiError(400, "Upload a file in 'file' field.", "MISSING_FILE");
  const uploadedById = await getViewerEmployeeKey(req.user);
  const storage = await saveFile({
    folder: "uploads",
    fileName: file.originalname || "file.bin",
    mimeType: file.mimetype || "application/octet-stream",
    buffer: file.buffer,
  });
  const doc = await StoredFileDoc.create({
    name: file.originalname || storage.fileName,
    mime: file.mimetype || storage.mimeType,
    size: file.size,
    storage,
    uploadedById,
  });
  res.status(201).json({
    succeeded: true,
    data: { id: doc.externalId, name: doc.name, mime: doc.mime, size: doc.size },
  });
});

export const publicUploadResume = asyncHandler(async (req, res) => {
  const file = req.file;
  if (!file) throw new ApiError(400, "Upload a resume file in 'file' field.", "MISSING_FILE");
  const storage = await saveFile({
    folder: "public-resumes",
    fileName: file.originalname || "resume.pdf",
    mimeType: file.mimetype || "application/pdf",
    buffer: file.buffer,
  });
  const doc = await StoredFileDoc.create({
    name: file.originalname || storage.fileName,
    mime: file.mimetype || storage.mimeType,
    size: file.size,
    storage,
  });
  res.status(201).json({ succeeded: true, data: { id: doc.externalId, name: doc.name, mime: doc.mime, size: doc.size } });
});

export const getFileMeta = asyncHandler(async (req, res) => {
  const doc = await StoredFileDoc.findOne({ externalId: String(req.params.id) });
  if (!doc) throw new ApiError(404, "File not found.", "NOT_FOUND");
  await assertCanReadFile(doc, req.user);
  res.json({ succeeded: true, data: { id: doc.externalId, name: doc.name, mime: doc.mime, size: doc.size } });
});

export const downloadFile = asyncHandler(async (req, res) => {
  const doc = await StoredFileDoc.findOne({ externalId: String(req.params.id) });
  if (!doc) throw new ApiError(404, "File not found.", "NOT_FOUND");
  await assertCanReadFile(doc, req.user);

  const bytes = await readFile(doc.storage);
  const inline = req.query.download === undefined && /^(application\/pdf|image\/|text\/plain)/.test(doc.mime || "");
  res.setHeader("Content-Type", doc.mime || "application/octet-stream");
  res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(doc.name)}`);
  res.send(bytes);
});
