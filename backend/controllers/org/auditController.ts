import { z } from "zod";
import { AuditLog } from "../../models/AuditLog";
import { asyncHandler } from "../../utils/asyncHandler";
import { getViewerEmployeeKey, isAdminOrHr } from "../../utils/identity";
import { parsePageParams } from "../../utils/pagination";

const createAuditSchema = z.object({
  actorId: z.string().nullable().optional(),
  actorLabel: z.string().max(120).optional(),
  action: z.string().min(1).max(64),
  entity: z.string().min(1).max(64),
  entityId: z.union([z.string(), z.number()]).nullable().optional(),
  summary: z.string().max(2000).default(""),
  changes: z.record(z.string(), z.object({ from: z.unknown(), to: z.unknown() })).nullable().optional(),
});

export const createAuditLog = asyncHandler(async (req, res) => {
  const input = createAuditSchema.parse(req.body ?? {});
  const isAdmin = isAdminOrHr(req.user);
  const me = await getViewerEmployeeKey(req.user);

  // Regular users cannot spoof system events or another actor's identity.
  const actorType = isAdmin && input.actorId === null ? "system" : "user";
  const actorId = isAdmin ? (input.actorId === undefined ? (me ?? req.user?.id ?? null) : input.actorId) : (me ?? req.user?.id ?? null);
  const actorLabel = isAdmin ? (input.actorLabel ?? req.user?.name ?? "system") : (req.user?.name ?? "user");

  const doc = await AuditLog.create({
    actorType,
    actorId,
    actorLabel,
    action: input.action,
    entity: input.entity,
    entityId: input.entityId != null ? String(input.entityId) : undefined,
    summary: input.summary,
    changes: input.changes ?? null,
    at: new Date(),
  });
  res.status(201).json({ succeeded: true, data: doc });
});

export const listAuditLogs = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>, 50);
  const limit = req.query.limit ? Math.min(1000, Math.max(1, Number(req.query.limit) || 50)) : params.pageSize;
  const [total, data] = await Promise.all([
    AuditLog.countDocuments(),
    AuditLog.find().sort({ at: -1 }).skip(req.query.limit ? 0 : params.skip).limit(limit),
  ]);
  res.json({ succeeded: true, data, totalRecords: total, pageNumber: params.pageNumber, pageSize: limit });
});
