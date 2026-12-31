import { z } from "zod";
import { OnboardingTask, OnboardingTaskTemplate } from "../../models/Onboarding";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { resolveStoredFile, getViewerEmployeeKey, getVisibleEmployeeKeys, isAdminOrHr } from "../../utils/identity";

export const listOnboardingTemplates = asyncHandler(async (req, res) => {
  const filter = req.query.includeInactive === "true" ? {} : { active: true };
  res.json({ succeeded: true, data: await OnboardingTaskTemplate.find(filter).sort({ sort: 1 }) });
});

export const createOnboardingTemplate = asyncHandler(async (req, res) => {
  const input = z
    .object({
      title: z.string().min(1),
      description: z.string().optional(),
      owner: z.enum(["employee", "manager", "hr"]),
      stage: z.enum(["before_joining", "joining_day", "after_joining"]),
      days: z.number().int().min(0).default(0),
      kind: z.enum(["general", "document"]).default("general"),
      sort: z.number().int().default(0),
      active: z.boolean().default(true),
    })
    .parse(req.body ?? {});
  res.status(201).json({ succeeded: true, data: await OnboardingTaskTemplate.create(input) });
});

export const upsertOnboardingTemplate = asyncHandler(async (req, res) => {
  const input = z
    .object({
      title: z.string().min(1).optional(),
      description: z.string().nullable().optional(),
      owner: z.enum(["employee", "manager", "hr"]).optional(),
      stage: z.enum(["before_joining", "joining_day", "after_joining"]).optional(),
      days: z.number().int().min(0).optional(),
      kind: z.enum(["general", "document"]).optional(),
      sort: z.number().int().optional(),
      active: z.boolean().optional(),
    })
    .parse(req.body ?? {});
  const doc = await OnboardingTaskTemplate.findOneAndUpdate({ externalId: String(req.params.id) }, { $set: input }, { returnDocument: "after" });
  if (!doc) throw new ApiError(404, "Onboarding template not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: doc });
});

export const deleteOnboardingTemplate = asyncHandler(async (req, res) => {
  await OnboardingTaskTemplate.deleteOne({ externalId: String(req.params.id) });
  res.json({ succeeded: true });
});

export const createOnboardingTask = asyncHandler(async (req, res) => {
  const input = z
    .object({
      employeeId: z.string().min(1),
      title: z.string().min(1),
      description: z.string().optional(),
      owner: z.enum(["employee", "manager", "hr"]),
      assigneeId: z.string().nullable().optional(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      kind: z.enum(["general", "document"]).default("general"),
      sort: z.number().int().default(0),
    })
    .parse(req.body ?? {});
  const doc = await OnboardingTask.create({
    kekaEmployeeId: input.employeeId,
    title: input.title,
    description: input.description,
    owner: input.owner,
    assigneeId: input.assigneeId ?? undefined,
    dueDate: input.dueDate,
    kind: input.kind,
    sort: input.sort,
  });
  res.status(201).json({ succeeded: true, data: doc });
});

export const listOnboardingTasks = asyncHandler(async (req, res) => {
  const { isAdmin, me, keys } = await getVisibleEmployeeKeys(req.user);
  const filter: Record<string, unknown> = {};
  if (typeof req.query.employeeId === "string" && req.query.employeeId) {
    if (!isAdmin && !(keys ?? []).includes(req.query.employeeId) && req.query.employeeId !== me) {
      throw new ApiError(403, "Forbidden.", "FORBIDDEN");
    }
    filter.kekaEmployeeId = req.query.employeeId;
  }
  if (typeof req.query.status === "string" && req.query.status) filter.status = req.query.status;
  if (!isAdmin && !filter.kekaEmployeeId) {
    filter.$or = [...(me ? [{ assigneeId: me }] : []), { kekaEmployeeId: { $in: keys ?? [] } }];
  }
  res.json({ succeeded: true, data: await OnboardingTask.find(filter).sort({ dueDate: 1 }).limit(500) });
});

export const updateOnboardingTask = asyncHandler(async (req, res) => {
  const { status, note, fileId } = z
    .object({
      status: z.enum(["not_started", "in_progress", "done"]).optional(),
      note: z.string().nullable().optional(),
      fileId: z.string().nullable().optional(),
    })
    .parse(req.body ?? {});
  const task = await OnboardingTask.findOne({ externalId: String(req.params.id) });
  if (!task) throw new ApiError(404, "Onboarding task not found.", "NOT_FOUND");
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    if (!me || task.assigneeId !== me) throw new ApiError(403, "This task is assigned to someone else.", "FORBIDDEN");
  }
  if (status !== undefined) {
    task.status = status;
    if (status === "done") {
      task.completedBy = req.user?.email;
      task.completedAt = new Date();
    }
  }
  if (note !== undefined) task.note = note ?? undefined;
  if (fileId) task.file = await resolveStoredFile(fileId);
  await task.save();
  res.json({ succeeded: true, data: task });
});
