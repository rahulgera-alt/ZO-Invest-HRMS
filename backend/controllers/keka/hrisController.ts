import type { Request } from "express";
import { Employee } from "../../models/Employee";
import { HrisDocument } from "../../models/HrisDocument";
import { DocumentType, ExitReason, NoticePeriod } from "../../models/Lookups";
import { Form16Record } from "../../models/Payroll";
import {
  toKekaDocumentType,
  toKekaEmployee,
  toKekaExitReason,
  toKekaHrisDocument,
  toKekaNoticePeriod,
} from "../../services/kekaMapper";
import { readFile } from "../../services/storageService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { signDownloadToken, verifyDownloadToken } from "../../utils/crypto";
import { escapeRegex, kekaPaged, kekaSingle, parseCsvParam, parsePageParams } from "../../utils/pagination";

function reqOrigin(req: Request): string {
  return `${req.protocol}://${req.get("host") ?? "localhost"}`;
}

export function parseEmploymentStatus(raw: unknown): 0 | 1 | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const s = String(raw).trim().toLowerCase();
  if (s === "working" || s === "0" || s === "active") return 0;
  if (s === "relieved" || s === "1" || s === "exited" || s === "inactive") return 1;
  return null;
}

export const resolveEmployeeKeys = async (rawKeys: string[]): Promise<string[]> => {
  if (!rawKeys.length) return [];
  const upper = rawKeys.map((k) => k.toUpperCase());
  const rows = await Employee.find({
    $or: [{ kekaEmployeeId: { $in: rawKeys } }, { employeeNumber: { $in: upper } }],
  })
    .select({ kekaEmployeeId: 1 })
    .lean();
  return [...new Set([...rawKeys, ...rows.map((r) => r.kekaEmployeeId)])];
};

export const listKekaEmployees = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const filter: Record<string, unknown> = {};

  const status = parseEmploymentStatus(req.query.employmentStatus);
  if (status !== null) filter.employmentStatus = status;

  if (req.query.inProbation === "true") filter.inProbation = true;
  else if (req.query.inProbation === "false") filter.inProbation = false;

  const ids = parseCsvParam(req.query.employeeIds);
  const nums = parseCsvParam(req.query.employeeNumbers).map((s) => s.toUpperCase());
  const orClauses: Record<string, unknown>[] = [];
  if (ids.length) {
    orClauses.push({ kekaEmployeeId: { $in: ids } }, { employeeNumber: { $in: ids.map((s) => s.toUpperCase()) } });
  }
  if (nums.length) {
    orClauses.push({ employeeNumber: { $in: nums } });
  }
  if (orClauses.length) filter.$or = orClauses;

  if (typeof req.query.searchKey === "string" && req.query.searchKey.trim()) {
    const rx = new RegExp(escapeRegex(req.query.searchKey.trim()), "i");
    const searchOr = [
      { displayName: rx },
      { firstName: rx },
      { lastName: rx },
      { employeeNumber: rx },
      { email: rx },
      { personalEmail: rx },
    ];
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or as Record<string, unknown>[] }, { $or: searchOr }];
      delete filter.$or;
    } else {
      filter.$or = searchOr;
    }
  }

  const [total, rows] = await Promise.all([
    Employee.countDocuments(filter),
    Employee.find(filter).sort({ employeeNumber: 1 }).skip(params.skip).limit(params.pageSize),
  ]);

  res.json(kekaPaged(req, rows.map(toKekaEmployee), total, params));
});

export const listKekaNoticePeriods = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const [total, rows] = await Promise.all([
    NoticePeriod.countDocuments({ active: true }),
    NoticePeriod.find({ active: true }).sort({ durationInDays: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaNoticePeriod), total, params));
});

export const listKekaExitReasons = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const [total, rows] = await Promise.all([
    ExitReason.countDocuments({ active: true }),
    ExitReason.find({ active: true }).sort({ name: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaExitReason), total, params));
});

export const listKekaDocumentTypes = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const [total, rows] = await Promise.all([
    DocumentType.countDocuments({ active: true }),
    DocumentType.find({ active: true }).sort({ name: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaDocumentType), total, params));
});

export const listKekaEmployeeDocumentsByType = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const empKey = String(req.params.kekaEmployeeId);
  const typeId = String(req.params.documentTypeId);
  const resolved = await resolveEmployeeKeys([empKey]);
  const filter = { kekaEmployeeId: { $in: resolved }, documentTypeId: typeId };

  const [total, rows] = await Promise.all([
    HrisDocument.countDocuments(filter),
    HrisDocument.find(filter).sort({ createdAt: -1 }).skip(params.skip).limit(params.pageSize),
  ]);
  const origin = reqOrigin(req);
  res.json(kekaPaged(req, rows.map((d) => toKekaHrisDocument(d, origin)), total, params));
});

export const listKekaEmployeeDocuments = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const empKey = String(req.params.kekaEmployeeId);
  const resolved = await resolveEmployeeKeys([empKey]);
  const filter = { kekaEmployeeId: { $in: resolved } };

  const [total, rows] = await Promise.all([
    HrisDocument.countDocuments(filter),
    HrisDocument.find(filter).sort({ createdAt: -1 }).skip(params.skip).limit(params.pageSize),
  ]);
  const origin = reqOrigin(req);
  res.json(kekaPaged(req, rows.map((d) => toKekaHrisDocument(d, origin)), total, params));
});

export const getKekaDocumentAttachment = asyncHandler(async (req, res) => {
  const empKey = String(req.params.kekaEmployeeId);
  const docId = String(req.params.kekaDocumentId);
  const attId = String(req.params.kekaAttachmentId);
  const resolved = await resolveEmployeeKeys([empKey]);

  const doc = await HrisDocument.findOne({ externalId: docId, kekaEmployeeId: { $in: resolved } });
  if (!doc) throw new ApiError(404, "Document not found.", "NOT_FOUND");
  const att = doc.attachments.find((a) => a.id === attId);
  if (!att) throw new ApiError(404, "Attachment not found.", "NOT_FOUND");

  const accept = String(req.headers.accept ?? "").toLowerCase();
  if (req.query.direct === "true" || (accept.includes("application/pdf") && !accept.includes("application/json"))) {
    const bytes = await readFile(att.storage);
    res.setHeader("Content-Type", att.mimeType || "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${att.fileName.replace(/"/g, "")}"`);
    res.send(bytes);
    return;
  }

  const token = signDownloadToken({
    kind: "hris_attachment",
    docId: doc.externalId,
    attachmentId: att.id,
  });
  res.json(
    kekaSingle({
      id: att.id,
      fileName: att.fileName,
      mimeType: att.mimeType,
      size: att.size,
      fileURL: `${reqOrigin(req)}/api/v1/files/signed?token=${encodeURIComponent(token)}`,
    })
  );
});

/** Public HMAC-signed file endpoint consumed by zo-alum's kekaFetchBinary(fileURL). */
export const downloadSignedFile = asyncHandler(async (req, res) => {
  const token = String(req.params.token ?? req.query.token ?? "");
  const payload = verifyDownloadToken(token);
  if (!payload) throw new ApiError(403, "Invalid or expired download link.", "INVALID_SIGNED_URL");

  if (payload.kind === "hris_attachment") {
    const doc = await HrisDocument.findOne({ externalId: payload.docId });
    const att = doc?.attachments.find((a) => a.id === payload.attachmentId);
    if (!att) throw new ApiError(404, "File not found.", "NOT_FOUND");
    const bytes = await readFile(att.storage);
    res.setHeader("Content-Type", att.mimeType || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${att.fileName.replace(/"/g, "")}"`);
    res.send(bytes);
    return;
  }

  const rec = await Form16Record.findOne({ externalId: payload.docId });
  const ref = payload.part === "b" ? rec?.partB : rec?.partA ?? rec?.partB;
  if (!ref) throw new ApiError(404, "Form 16 file not found.", "NOT_FOUND");
  const bytes = await readFile(ref);
  res.setHeader("Content-Type", ref.mimeType || "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${ref.fileName.replace(/"/g, "")}"`);
  res.send(bytes);
});
