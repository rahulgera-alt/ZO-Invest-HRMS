import crypto from "crypto";
import { z } from "zod";
import { AuditLog } from "../../models/AuditLog";
import { Employee } from "../../models/Employee";
import { Candidate, OnboardingTask, OnboardingTaskTemplate } from "../../models/Onboarding";
import { Setting } from "../../models/Settings";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { addDays, todayIST } from "../../utils/dates";

const DEFAULT_ONB_SETTINGS = {
  documents: [
    { name: "PAN card", required: true },
    { name: "Aadhaar card", required: true },
    { name: "Passport-size photo", required: true },
    { name: "Highest education certificate", required: true },
    { name: "Last 3 months' payslips", required: false },
    { name: "Relieving letter from last employer", required: false },
    { name: "Bank account proof (cancelled cheque)", required: true },
  ],
  offerTemplate: "Dear {{first_name}}, we are delighted to offer you {{job_title}} joining on {{joining_date}} at CTC {{ctc}}.",
  welcome: "Welcome to ZOInvest!",
  afterJoining: "active",
};

export async function getOnbSettingsObj() {
  const row = await Setting.findOne({ key: "onboarding" }).lean();
  return { ...DEFAULT_ONB_SETTINGS, ...((row?.value as object) ?? {}) };
}

async function nextEmployeeNumber(): Promise<string> {
  const n = await Employee.countDocuments();
  return `ZOI-${String(n + 1).padStart(4, "0")}`;
}

export const getOnboardingSettings = asyncHandler(async (_req, res) => {
  res.json({ succeeded: true, data: await getOnbSettingsObj() });
});

export const updateOnboardingSettings = asyncHandler(async (req, res) => {
  const cur = await getOnbSettingsObj();
  const next = { ...cur, ...(req.body && typeof req.body === "object" ? req.body : {}) };
  await Setting.findOneAndUpdate({ key: "onboarding" }, { key: "onboarding", value: next }, { upsert: true });
  res.json({ succeeded: true, data: next });
});

export const listCandidates = asyncHandler(async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (typeof req.query.stage === "string" && req.query.stage) filter.stage = req.query.stage;
  res.json({ succeeded: true, data: await Candidate.find(filter).sort({ createdAt: -1 }).limit(300) });
});

export const createCandidate = asyncHandler(async (req, res) => {
  const input = z
    .object({
      firstName: z.string().min(1),
      lastName: z.string().default(""),
      email: z.string().email(),
      phone: z.string().optional(),
      gender: z.string().optional(),
      designation: z.string().optional(),
      department: z.string().optional(),
      location: z.string().optional(),
      managerId: z.string().optional(),
      employmentType: z.enum(["full_time", "intern", "contract", "consultant"]).default("full_time"),
      joiningDate: z.string().optional(),
    })
    .parse(req.body ?? {});
  const s = await getOnbSettingsObj();
  const cand = await Candidate.create({
    ...input,
    ownerId: req.user?.email,
    docs: (s.documents as Array<{ name: string; required: boolean }>).map((d) => ({ ...d, status: "pending" })),
    bgv: { status: "not_started" },
  });
  res.status(201).json({ succeeded: true, data: cand });
});

export const getCandidate = asyncHandler(async (req, res) => {
  const cand = await Candidate.findOne({ externalId: String(req.params.id) });
  if (!cand) throw new ApiError(404, "Candidate not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: cand });
});

export const patchCandidate = asyncHandler(async (req, res) => {
  const cand = await Candidate.findOne({ externalId: String(req.params.id) });
  if (!cand) throw new ApiError(404, "Candidate not found.", "NOT_FOUND");
  const b = req.body ?? {};
  const allowed = ["firstName", "lastName", "email", "phone", "gender", "designation", "department", "location", "managerId", "employmentType", "joiningDate", "stage", "offer", "offerReleasedAt", "respondedAt", "responseNote", "docs", "employeeId", "archiveReason", "ownerId", "jobId", "applicationId", "bgv"] as const;
  for (const key of allowed) {
    if (b[key] !== undefined) (cand as unknown as Record<string, unknown>)[key] = b[key];
  }
  if (b.docs !== undefined) cand.markModified("docs");
  if (b.offer !== undefined) cand.markModified("offer");
  if (b.bgv !== undefined) cand.markModified("bgv");
  await cand.save();
  res.json({ succeeded: true, data: cand });
});

export const regeneratePortalLink = asyncHandler(async (req, res) => {
  const token = crypto.randomBytes(24).toString("base64url");
  const cand = await Candidate.findOneAndUpdate({ externalId: String(req.params.id) }, { $set: { token } }, { returnDocument: "after" });
  if (!cand) throw new ApiError(404, "Candidate not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: cand });
});

export const releaseOffer = asyncHandler(async (req, res) => {
  const input = z.object({ ctc: z.string().min(1), joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), letter: z.string().min(10) }).parse(req.body ?? {});
  const cand = await Candidate.findOneAndUpdate(
    { externalId: String(req.params.id) },
    { offer: input, joiningDate: input.joiningDate, stage: "offer_released", offerReleasedAt: new Date() },
    { returnDocument: "after" }
  );
  if (!cand) throw new ApiError(404, "Candidate not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: cand });
});

export const updateCandidateBgv = asyncHandler(async (req, res) => {
  const input = z.object({ status: z.enum(["not_started", "in_progress", "clear", "discrepancy"]), agency: z.string().optional(), note: z.string().optional() }).parse(req.body ?? {});
  const cand = await Candidate.findOneAndUpdate(
    { externalId: String(req.params.id) },
    { bgv: { ...input, updatedAt: new Date().toISOString(), by: req.user?.email } },
    { returnDocument: "after" }
  );
  if (!cand) throw new ApiError(404, "Candidate not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: cand });
});

export const verifyCandidateDoc = asyncHandler(async (req, res) => {
  const idx = Number(req.params.index);
  const { status, note } = z.object({ status: z.enum(["verified", "rejected"]), note: z.string().optional() }).parse(req.body ?? {});
  const cand = await Candidate.findOne({ externalId: String(req.params.id) });
  if (!cand || !cand.docs[idx]) throw new ApiError(404, "Candidate document not found.", "NOT_FOUND");
  cand.docs[idx].status = status;
  cand.docs[idx].note = note;
  cand.markModified("docs");
  await cand.save();
  res.json({ succeeded: true, data: cand });
});

export const archiveCandidate = asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().optional() }).parse(req.body ?? {});
  const cand = await Candidate.findOneAndUpdate(
    { externalId: String(req.params.id) },
    { stage: "archived", archiveReason: reason },
    { returnDocument: "after" }
  );
  if (!cand) throw new ApiError(404, "Candidate not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: cand });
});

export const hireCandidate = asyncHandler(async (req, res) => {
  const cand = await Candidate.findOne({ externalId: String(req.params.id) });
  if (!cand) throw new ApiError(404, "Candidate not found.", "NOT_FOUND");
  if (cand.stage === "hired" && cand.employeeId) {
    throw new ApiError(409, "Candidate is already hired.", "ALREADY_HIRED");
  }
  const s = await getOnbSettingsObj();
  const employeeNumber = await nextEmployeeNumber();
  const joiningDate = cand.joiningDate || todayIST();
  const emp = await Employee.create({
    kekaEmployeeId: crypto.randomUUID(),
    employeeNumber,
    firstName: cand.firstName,
    lastName: cand.lastName,
    displayName: `${cand.firstName} ${cand.lastName}`.trim(),
    email: cand.email,
    personalEmail: cand.email,
    mobilePhone: cand.phone,
    gender: cand.gender,
    designation: cand.designation,
    department: cand.department,
    location: cand.location,
    employmentType: cand.employmentType,
    joiningDate,
    employmentStatus: 0,
    hrmsStatus: s.afterJoining === "probation" ? "probation" : "active",
    inProbation: s.afterJoining === "probation",
  });

  const templates = await OnboardingTaskTemplate.find({ active: true }).sort({ sort: 1 });
  if (templates.length) {
    await OnboardingTask.insertMany(
      templates.map((tpl) => ({
        kekaEmployeeId: emp.kekaEmployeeId,
        title: tpl.title,
        description: tpl.description,
        owner: tpl.owner,
        assigneeId: tpl.owner === "employee" ? emp.kekaEmployeeId : tpl.owner === "manager" ? cand.managerId : undefined,
        dueDate: tpl.stage === "before_joining" ? addDays(joiningDate, -tpl.days) : tpl.stage === "after_joining" ? addDays(joiningDate, tpl.days) : joiningDate,
        kind: tpl.kind,
        sort: tpl.sort,
      }))
    );
  }

  cand.stage = "hired";
  cand.employeeId = emp.kekaEmployeeId;
  await cand.save();
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "admin",
    action: "CANDIDATE_HIRED",
    entity: "candidate",
    entityId: cand.externalId,
    summary: `Hired ${emp.displayName} as ${emp.employeeNumber}`,
  });
  res.status(201).json({ succeeded: true, data: { candidate: cand, employee: emp } });
});
