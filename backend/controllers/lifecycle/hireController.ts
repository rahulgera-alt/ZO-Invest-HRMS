import { z } from "zod";
import { Employee } from "../../models/Employee";
import { Application, Interview, Job, Requisition } from "../../models/Hire";
import { Setting } from "../../models/Settings";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { getViewerEmployeeKey, isAdminOrHr, isOnHiringTeam } from "../../utils/identity";

const updateJobSchema = z
  .object({
    title: z.string().min(2).max(120).optional(),
    requisitionId: z.string().nullable().optional(),
    department: z.string().nullable().optional(),
    location: z.string().nullable().optional(),
    employmentType: z.enum(["full_time", "intern", "contract", "consultant"]).optional(),
    openings: z.number().int().min(1).max(200).optional(),
    targetDate: z.string().nullable().optional(),
    experience: z.string().max(60).nullable().optional(),
    salaryRange: z.string().max(60).nullable().optional(),
    description: z.string().max(10000).optional(),
    stages: z.array(z.string().min(1).max(40)).min(1).max(20).optional(),
    scorecard: z.array(z.string().min(1).max(60)).max(12).optional(),
    hiringManagerId: z.string().nullable().optional(),
    recruiterId: z.string().nullable().optional(),
    team: z.array(z.string().min(1)).max(30).optional(),
    status: z.enum(["open", "on_hold", "closed", "filled"]).optional(),
    visibility: z.enum(["online", "offline", "confidential"]).optional(),
    internal: z.boolean().optional(),
    priority: z.boolean().optional(),
  })
  .strict();

const DEFAULT_HIRE_SETTINGS = {
  stages: ["Sourced", "Screening", "Test", "Face to face Interview", "HR Round"],
  archiveReasons: ["Not a fit for the role", "Skills mismatch", "Salary expectations too high", "Candidate withdrew", "Position filled"],
  sources: ["Added by recruiter", "Career site", "Employee referral", "LinkedIn", "Naukri", "Internal job"],
  scorecard: ["Role knowledge", "Problem solving", "Communication", "Culture fit"],
  jobPrefix: "JOB",
  coolOffDays: 90,
};

export async function getHireSettingsObj() {
  const row = await Setting.findOne({ key: "hire" }).lean();
  return { ...DEFAULT_HIRE_SETTINGS, ...((row?.value as object) ?? {}) };
}

export const getHireSettings = asyncHandler(async (_req, res) => {
  res.json({ succeeded: true, data: await getHireSettingsObj() });
});

export const updateHireSettings = asyncHandler(async (req, res) => {
  const cur = await getHireSettingsObj();
  const next = { ...cur, ...(req.body && typeof req.body === "object" ? req.body : {}) };
  await Setting.findOneAndUpdate({ key: "hire" }, { key: "hire", value: next }, { upsert: true });
  res.json({ succeeded: true, data: next });
});

export const listRequisitions = asyncHandler(async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (typeof req.query.status === "string" && req.query.status) filter.status = req.query.status;
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    filter.$or = [{ requestedBy: req.user?.email }, ...(me ? [{ hiringManagerId: me }] : [])];
  }
  res.json({ succeeded: true, data: await Requisition.find(filter).sort({ createdAt: -1 }) });
});

export const createRequisition = asyncHandler(async (req, res) => {
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    const hasReports = me ? Boolean(await Employee.exists({ "reportsTo.id": me, employmentStatus: 0 })) : false;
    if (!hasReports) throw new ApiError(403, "Only managers and HR can raise a requisition.", "FORBIDDEN");
  }
  const input = z
    .object({
      title: z.string().min(2),
      department: z.string().optional(),
      location: z.string().optional(),
      employmentType: z.enum(["full_time", "intern", "contract", "consultant"]).default("full_time"),
      openings: z.number().int().min(1).default(1),
      budgetMin: z.number().optional(),
      budgetMax: z.number().optional(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      kind: z.enum(["new", "backfill"]).default("new"),
      justification: z.string().optional(),
      hiringManagerId: z.string().optional(),
    })
    .parse(req.body ?? {});
  const doc = await Requisition.create({ ...input, requestedBy: req.user?.email ?? "unknown" });
  res.status(201).json({ succeeded: true, data: doc });
});

export const decideRequisition = asyncHandler(async (req, res) => {
  const { status, decisionNote } = z.object({ status: z.enum(["approved", "rejected", "closed", "filled"]), decisionNote: z.string().optional() }).parse(req.body ?? {});
  const doc = await Requisition.findOneAndUpdate(
    { externalId: String(req.params.id) },
    { status, decisionNote, decidedBy: req.user?.email, decidedAt: new Date() },
    { returnDocument: "after" }
  );
  if (!doc) throw new ApiError(404, "Requisition not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: doc });
});

export const listJobs = asyncHandler(async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (typeof req.query.status === "string" && req.query.status) filter.status = req.query.status;
  const rows = await Job.find(filter).sort({ createdAt: -1 });
  if (isAdminOrHr(req.user)) return res.json({ succeeded: true, data: rows });
  const me = await getViewerEmployeeKey(req.user);
  res.json({ succeeded: true, data: rows.filter((j) => j.visibility !== "confidential" || isOnHiringTeam(j, me)) });
});

export const createJob = asyncHandler(async (req, res) => {
  const s = await getHireSettingsObj();
  const input = z
    .object({
      title: z.string().min(2),
      requisitionId: z.string().optional(),
      department: z.string().optional(),
      location: z.string().optional(),
      employmentType: z.enum(["full_time", "intern", "contract", "consultant"]).default("full_time"),
      openings: z.number().int().min(1).default(1),
      targetDate: z.string().optional(),
      experience: z.string().optional(),
      salaryRange: z.string().optional(),
      description: z.string().default(""),
      stages: z.array(z.string()).min(1).max(20).optional(),
      scorecard: z.array(z.string()).optional(),
      visibility: z.enum(["online", "offline", "confidential"]).default("offline"),
      internal: z.boolean().default(true),
      priority: z.boolean().default(false),
    })
    .parse(req.body ?? {});
  const count = await Job.countDocuments();
  const code = `${s.jobPrefix}-${String(count + 1).padStart(3, "0")}`;
  const doc = await Job.create({
    ...input,
    code,
    stages: input.stages ?? s.stages,
    scorecard: input.scorecard ?? s.scorecard,
    createdBy: req.user?.email,
  });
  res.status(201).json({ succeeded: true, data: doc });
});

export const getJob = asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const job = await Job.findOne({ $or: [{ externalId: id }, { code: id.toUpperCase() }] });
  if (!job) throw new ApiError(404, "Job not found.", "NOT_FOUND");
  const isAdmin = isAdminOrHr(req.user);
  const me = isAdmin ? null : await getViewerEmployeeKey(req.user);
  const onTeam = isAdmin || isOnHiringTeam(job, me);
  if (!onTeam && job.visibility === "confidential") throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  const applications = onTeam
    ? await Application.find({ jobId: job.externalId }).sort({ createdAt: -1 })
    : me
      ? await Application.find({ jobId: job.externalId, referredBy: me }).sort({ createdAt: -1 })
      : [];
  res.json({ succeeded: true, data: { job, applications } });
});

export const updateJob = asyncHandler(async (req, res) => {
  const patch = updateJobSchema.parse(req.body ?? {});
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, 1> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) $unset[k] = 1;
    else if (v !== undefined) $set[k] = v;
  }
  const update: Record<string, unknown> = {};
  if (Object.keys($set).length) update.$set = $set;
  if (Object.keys($unset).length) update.$unset = $unset;
  const job = await Job.findOneAndUpdate({ externalId: String(req.params.id) }, update, { returnDocument: "after" });
  if (!job) throw new ApiError(404, "Job not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: job });
});

export const listHireInsights = asyncHandler(async (_req, res) => {
  const [openJobs, apps, interviews, reqs] = await Promise.all([
    Job.countDocuments({ status: "open" }),
    Application.find().select({ stage: 1, source: 1 }).lean(),
    Interview.countDocuments({ status: "scheduled" }),
    Requisition.countDocuments({ status: "pending" }),
  ]);
  const byStage: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  for (const a of apps) {
    byStage[a.stage] = (byStage[a.stage] ?? 0) + 1;
    bySource[a.source] = (bySource[a.source] ?? 0) + 1;
  }
  res.json({
    succeeded: true,
    data: { openJobs, totalApplications: apps.length, scheduledInterviews: interviews, pendingRequisitions: reqs, byStage, bySource },
  });
});
