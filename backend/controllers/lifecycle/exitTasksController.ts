import { z } from "zod";
import { ExitRecord, ExitTask, ExitTaskTemplate } from "../../models/Exits";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { getViewerEmployeeKey, getVisibleEmployeeKeys, isAdminOrHr } from "../../utils/identity";

export const listExitTaskTemplates = asyncHandler(async (req, res) => {
  const filter = req.query.includeInactive === "true" ? {} : { active: true };
  res.json({ succeeded: true, data: await ExitTaskTemplate.find(filter).sort({ sort: 1 }) });
});

export const createExitTaskTemplate = asyncHandler(async (req, res) => {
  const input = z
    .object({
      title: z.string().min(1),
      description: z.string().optional(),
      owner: z.enum(["employee", "manager", "hr"]),
      daysBefore: z.number().int().min(0).default(0),
      sort: z.number().int().default(0),
      active: z.boolean().default(true),
    })
    .parse(req.body ?? {});
  const doc = await ExitTaskTemplate.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});

export const upsertExitTemplate = asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const input = z
    .object({
      title: z.string().min(1).optional(),
      description: z.string().nullable().optional(),
      owner: z.enum(["employee", "manager", "hr"]).optional(),
      daysBefore: z.number().int().min(0).optional(),
      sort: z.number().int().optional(),
      active: z.boolean().optional(),
    })
    .parse(req.body ?? {});
  const doc = await ExitTaskTemplate.findOneAndUpdate({ externalId: id }, { $set: input }, { returnDocument: "after" });
  if (!doc) throw new ApiError(404, "Exit task template not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: doc });
});

export const deleteExitTemplate = asyncHandler(async (req, res) => {
  await ExitTaskTemplate.deleteOne({ externalId: String(req.params.id) });
  res.json({ succeeded: true });
});

export const createExitTask = asyncHandler(async (req, res) => {
  const exit = await ExitRecord.findOne({ externalId: String(req.params.id) });
  if (!exit) throw new ApiError(404, "Exit not found.", "NOT_FOUND");
  const input = z
    .object({
      title: z.string().min(1),
      description: z.string().optional(),
      owner: z.enum(["employee", "manager", "hr"]),
      assigneeId: z.string().nullable().optional(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      sort: z.number().int().default(0),
    })
    .parse(req.body ?? {});
  const doc = await ExitTask.create({ ...input, assigneeId: input.assigneeId ?? undefined, exitId: exit.externalId });
  res.status(201).json({ succeeded: true, data: doc });
});

export const listExitTasks = asyncHandler(async (req, res) => {
  const { isAdmin, me, keys } = await getVisibleEmployeeKeys(req.user);
  const filter: Record<string, unknown> = {};
  if (typeof req.query.exitId === "string" && req.query.exitId) filter.exitId = req.query.exitId;
  if (typeof req.query.status === "string" && req.query.status) filter.status = req.query.status;
  if (!isAdmin) {
    const visibleExits = await ExitRecord.find({ kekaEmployeeId: { $in: keys ?? [] } }).select({ externalId: 1 }).lean();
    const exitIds = visibleExits.map((e) => e.externalId);
    filter.$or = [...(me ? [{ assigneeId: me }] : []), { exitId: { $in: exitIds } }];
  }
  res.json({ succeeded: true, data: await ExitTask.find(filter).sort({ dueDate: 1 }) });
});

export const updateExitTask = asyncHandler(async (req, res) => {
  const { status, note } = z
    .object({ status: z.enum(["not_started", "in_progress", "done"]), note: z.string().optional() })
    .parse(req.body ?? {});
  const task = await ExitTask.findOne({ externalId: String(req.params.id) });
  if (!task) throw new ApiError(404, "Exit task not found.", "NOT_FOUND");
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    if (!me || task.assigneeId !== me) throw new ApiError(403, "This task is assigned to someone else.", "FORBIDDEN");
  }
  task.status = status;
  if (note !== undefined) task.note = note;
  if (status === "done") {
    task.completedBy = req.user?.email;
    task.completedAt = new Date();
  }
  await task.save();
  res.json({ succeeded: true, data: task });
});
