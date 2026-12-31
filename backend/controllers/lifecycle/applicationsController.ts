import { z } from "zod";
import { Application, Interview, Job, Scorecard } from "../../models/Hire";
import { Candidate } from "../../models/Onboarding";
import { saveFile } from "../../services/storageService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { getViewerEmployeeKey, isAdminOrHr, isOnHiringTeam, resolveStoredFile } from "../../utils/identity";
import { getOnbSettingsObj } from "./onboardingController";

async function teamJobIds(viewerKey: string | null): Promise<string[]> {
  if (!viewerKey) return [];
  const jobs = await Job.find({
    $or: [{ hiringManagerId: viewerKey }, { recruiterId: viewerKey }, { team: viewerKey }],
  })
    .select({ externalId: 1 })
    .lean();
  return jobs.map((j) => j.externalId);
}

export const listApplications = asyncHandler(async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (typeof req.query.jobId === "string" && req.query.jobId) filter.jobId = req.query.jobId;
  if (typeof req.query.stage === "string" && req.query.stage) filter.stage = req.query.stage;
  if (req.query.talentPool === "true") filter.talentPool = true;
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    const jobIds = await teamJobIds(me);
    const ivApps = me ? await Interview.find({ interviewerIds: me }).distinct("applicationId") : [];
    filter.$or = [
      { jobId: { $in: jobIds } },
      ...(me ? [{ referredBy: me }] : []),
      ...(ivApps.length ? [{ externalId: { $in: ivApps } }] : []),
    ];
  }
  res.json({ succeeded: true, data: await Application.find(filter).sort({ createdAt: -1 }).limit(300) });
});

export const createApplication = asyncHandler(async (req, res) => {
  const job = await Job.findOne({ externalId: String(req.body?.jobId ?? "") });
  if (!job) throw new ApiError(404, "Job not found.", "NOT_FOUND");
  const isAdmin = isAdminOrHr(req.user);
  const me = await getViewerEmployeeKey(req.user);
  const source = String(req.body?.source ?? "Added by recruiter");
  const isReferral = source === "Employee referral" && job.status === "open" && job.internal && job.visibility !== "confidential";
  if (!isAdmin && !isOnHiringTeam(job, me) && !isReferral) {
    throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }
  let resumeRef;
  if (req.file) {
    resumeRef = await saveFile({
      folder: `resumes/${job.code}`,
      fileName: req.file.originalname || "resume.pdf",
      mimeType: req.file.mimetype || "application/pdf",
      buffer: req.file.buffer,
    });
  } else if (req.body?.resumeFileId) {
    resumeRef = await resolveStoredFile(String(req.body.resumeFileId));
  }
  const appDoc = await Application.create({
    jobId: job.externalId,
    firstName: String(req.body?.firstName ?? "").trim(),
    lastName: String(req.body?.lastName ?? "").trim(),
    email: String(req.body?.email ?? "").trim().toLowerCase(),
    phone: req.body?.phone ? String(req.body.phone) : undefined,
    currentCompany: req.body?.currentCompany ? String(req.body.currentCompany) : undefined,
    currentTitle: req.body?.currentTitle ? String(req.body.currentTitle) : undefined,
    experienceYears: req.body?.experienceYears ? String(req.body.experienceYears) : undefined,
    currentCtc: req.body?.currentCtc ? String(req.body.currentCtc) : undefined,
    expectedCtc: req.body?.expectedCtc ? String(req.body.expectedCtc) : undefined,
    noticeDays: req.body?.noticeDays != null ? Number(req.body.noticeDays) : undefined,
    linkedin: req.body?.linkedin ? String(req.body.linkedin) : undefined,
    referredBy: isAdmin || isOnHiringTeam(job, me) ? (req.body?.referredBy ? String(req.body.referredBy) : undefined) : (me ?? undefined),
    source,
    stage: isAdmin || isOnHiringTeam(job, me) ? (req.body?.stage ? String(req.body.stage) : (job.stages[0] ?? "Sourced")) : (job.stages[0] ?? "Sourced"),
    resume: resumeRef,
    ownerId: me ?? req.user?.email,
  });
  res.status(201).json({ succeeded: true, data: appDoc });
});

export const patchApplication = asyncHandler(async (req, res) => {
  const appDoc = await Application.findOne({ externalId: String(req.params.id) });
  if (!appDoc) throw new ApiError(404, "Application not found.", "NOT_FOUND");
  const isAdmin = isAdminOrHr(req.user);
  if (!isAdmin) {
    const me = await getViewerEmployeeKey(req.user);
    const job = await Job.findOne({ externalId: appDoc.jobId }).lean();
    if (!isOnHiringTeam(job, me)) throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }
  const b = req.body ?? {};
  if (!isAdmin && (b.stage === "Preboarding" || b.stage === "Hired" || b.candidateId !== undefined || b.hiredAt !== undefined)) {
    throw new ApiError(403, "Only HR/admin can move candidates to Preboarding or Hired.", "FORBIDDEN");
  }
  const allowed = ["firstName", "lastName", "email", "phone", "currentCompany", "currentTitle", "experienceYears", "currentCtc", "expectedCtc", "noticeDays", "linkedin", "source", "referredBy", "stage", "archiveReason", "talentPool", "tags", "candidateId", "hiredAt", "ownerId"] as const;
  for (const key of allowed) {
    if (b[key] !== undefined) (appDoc as unknown as Record<string, unknown>)[key] = b[key];
  }
  if (b.stage !== undefined) appDoc.stageAt = new Date();
  if (b.stage === "Hired" && !appDoc.hiredAt) appDoc.hiredAt = new Date();
  if (b.resumeFileId) appDoc.resume = await resolveStoredFile(String(b.resumeFileId));
  await appDoc.save();
  res.json({ succeeded: true, data: appDoc });
});

export const moveApplicationStage = asyncHandler(async (req, res) => {
  const { stage, archiveReason, talentPool } = z
    .object({ stage: z.string().min(1), archiveReason: z.string().optional(), talentPool: z.boolean().optional() })
    .parse(req.body ?? {});
  const appDoc = await Application.findOne({ externalId: String(req.params.id) });
  if (!appDoc) throw new ApiError(404, "Application not found.", "NOT_FOUND");
  appDoc.stage = stage;
  appDoc.stageAt = new Date();
  if (archiveReason !== undefined) appDoc.archiveReason = archiveReason;
  if (talentPool !== undefined) appDoc.talentPool = talentPool;
  if (stage === "Hired") appDoc.hiredAt = new Date();

  // Moving to Preboarding creates a linked Candidate portal record automatically.
  if (stage === "Preboarding" && !appDoc.candidateId) {
    const [job, onbSettings] = await Promise.all([
      Job.findOne({ externalId: appDoc.jobId }).lean(),
      getOnbSettingsObj(),
    ]);
    const cand = await Candidate.create({
      firstName: appDoc.firstName,
      lastName: appDoc.lastName,
      email: appDoc.email,
      phone: appDoc.phone,
      designation: job?.title,
      department: job?.department,
      location: job?.location,
      employmentType: job?.employmentType ?? "full_time",
      jobId: appDoc.jobId,
      applicationId: appDoc.externalId,
      docs: (onbSettings.documents as Array<{ name: string; required: boolean }>).map((d) => ({ ...d, status: "pending" as const })),
      bgv: { status: "not_started" },
    });
    appDoc.candidateId = cand.externalId;
  }
  await appDoc.save();
  res.json({ succeeded: true, data: appDoc });
});

export const listInterviews = asyncHandler(async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (typeof req.query.applicationId === "string" && req.query.applicationId) filter.applicationId = req.query.applicationId;
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    const jobIds = await teamJobIds(me);
    const teamApps = jobIds.length ? await Application.find({ jobId: { $in: jobIds } }).distinct("externalId") : [];
    filter.$or = [
      ...(me ? [{ interviewerIds: me }] : []),
      ...(teamApps.length ? [{ applicationId: { $in: teamApps } }] : []),
    ];
  }
  res.json({ succeeded: true, data: await Interview.find(filter).sort({ startsAt: 1 }).limit(300) });
});

export const createInterview = asyncHandler(async (req, res) => {
  const input = z
    .object({
      applicationId: z.string().min(1),
      stage: z.string().min(1),
      startsAt: z.string(),
      minutes: z.number().int().min(10).max(240).default(45),
      mode: z.enum(["video", "in_person", "phone"]).default("video"),
      where: z.string().optional(),
      interviewerIds: z.array(z.string()).default([]),
    })
    .parse(req.body ?? {});
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    const appDoc = await Application.findOne({ externalId: input.applicationId }).lean();
    if (!appDoc) throw new ApiError(404, "Application not found.", "NOT_FOUND");
    const job = await Job.findOne({ externalId: appDoc.jobId }).lean();
    if (!isOnHiringTeam(job, me)) throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }
  const doc = await Interview.create({ ...input, startsAt: new Date(input.startsAt), createdBy: req.user?.email ?? "system" });
  res.status(201).json({ succeeded: true, data: doc });
});

export const updateInterviewStatus = asyncHandler(async (req, res) => {
  const { status } = z.object({ status: z.enum(["scheduled", "done", "cancelled", "no_show"]) }).parse(req.body ?? {});
  const doc = await Interview.findOne({ externalId: String(req.params.id) });
  if (!doc) throw new ApiError(404, "Interview not found.", "NOT_FOUND");
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    const appDoc = await Application.findOne({ externalId: doc.applicationId }).lean();
    const job = appDoc ? await Job.findOne({ externalId: appDoc.jobId }).lean() : null;
    const isInterviewerDone = status === "done" && Boolean(me && doc.interviewerIds.includes(me));
    if (!isOnHiringTeam(job, me) && !isInterviewerDone) throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }
  doc.status = status;
  await doc.save();
  res.json({ succeeded: true, data: doc });
});

export const downloadInterviewIcs = asyncHandler(async (req, res) => {
  const iv = await Interview.findOne({ externalId: String(req.params.id) });
  if (!iv) throw new ApiError(404, "Interview not found.", "NOT_FOUND");
  const appDoc = await Application.findOne({ externalId: iv.applicationId });
  const job = appDoc ? await Job.findOne({ externalId: appDoc.jobId }) : null;
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    if (!isOnHiringTeam(job, me) && !(me && iv.interviewerIds.includes(me))) {
      throw new ApiError(403, "Forbidden.", "FORBIDDEN");
    }
  }
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const end = new Date(iv.startsAt.getTime() + iv.minutes * 60_000);
  const name = appDoc ? `${appDoc.firstName} ${appDoc.lastName}`.trim() : "Candidate";
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ZOInvest HRMS//Hire//EN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:interview-${iv.externalId}@zoinvest-hrms`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(iv.startsAt)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`${iv.stage}: ${name}${job ? ` (${job.title})` : ""}`)}`,
    iv.where ? `LOCATION:${esc(iv.where)}` : "",
    iv.status === "cancelled" ? "STATUS:CANCELLED" : "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="interview-${iv.externalId}.ics"`);
  res.send(ics);
});

export const listScorecards = asyncHandler(async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (typeof req.query.interviewId === "string" && req.query.interviewId) filter.interviewId = req.query.interviewId;
  if (typeof req.query.applicationId === "string" && req.query.applicationId) filter.applicationId = req.query.applicationId;
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    const jobIds = await teamJobIds(me);
    const teamApps = jobIds.length ? await Application.find({ jobId: { $in: jobIds } }).distinct("externalId") : [];
    filter.$or = [
      ...(me ? [{ interviewerId: me }] : []),
      ...(teamApps.length ? [{ applicationId: { $in: teamApps } }] : []),
    ];
  }
  res.json({ succeeded: true, data: await Scorecard.find(filter).sort({ submittedAt: -1 }).limit(1000) });
});

export const submitScorecard = asyncHandler(async (req, res) => {
  const input = z
    .object({
      interviewId: z.string().min(1),
      applicationId: z.string().min(1),
      ratings: z.record(z.string(), z.number().min(1).max(5)).default({}),
      recommendation: z.enum(["strong_yes", "yes", "no", "strong_no"]),
      notes: z.string().optional(),
    })
    .parse(req.body ?? {});
  const iv = await Interview.findOne({ externalId: input.interviewId }).lean();
  if (!iv || iv.status === "cancelled") throw new ApiError(404, "Interview not found.", "NOT_FOUND");
  const me = await getViewerEmployeeKey(req.user);
  if (!isAdminOrHr(req.user) && (!me || !iv.interviewerIds.includes(me))) {
    throw new ApiError(403, "Only assigned interviewers can submit this scorecard.", "FORBIDDEN");
  }
  const interviewerId = me ?? req.user?.id ?? "unknown";
  const doc = await Scorecard.findOneAndUpdate(
    { interviewId: input.interviewId, interviewerId },
    { ...input, interviewerId, submittedAt: new Date() },
    { upsert: true, returnDocument: "after" }
  );
  res.status(201).json({ succeeded: true, data: doc });
});

/** Public Careers (/careers) — no sign-in required. */
export const publicListCareers = asyncHandler(async (_req, res) => {
  const jobs = await Job.find({ status: "open", visibility: "online" })
    .select({ externalId: 1, code: 1, title: 1, department: 1, location: 1, employmentType: 1, experience: 1, description: 1 })
    .sort({ createdAt: -1 });
  res.json({ succeeded: true, data: jobs });
});

export const publicApplyCareer = asyncHandler(async (req, res) => {
  const job = await Job.findOne({ externalId: String(req.params.id), status: "open", visibility: "online" });
  if (!job) throw new ApiError(404, "Open role not found.", "NOT_FOUND");
  const firstName = String(req.body?.firstName ?? "").trim();
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  if (!firstName || !email.includes("@")) throw new ApiError(400, "Valid name and email are required.", "VALIDATION_ERROR");

  let resumeRef;
  if (req.file) {
    resumeRef = await saveFile({
      folder: `resumes/${job.code}`,
      fileName: req.file.originalname || "resume.pdf",
      mimeType: req.file.mimetype || "application/pdf",
      buffer: req.file.buffer,
    });
  } else if (req.body?.resumeFileId) {
    resumeRef = await resolveStoredFile(String(req.body.resumeFileId));
  }
  const appDoc = await Application.create({
    jobId: job.externalId,
    firstName,
    lastName: String(req.body?.lastName ?? "").trim(),
    email,
    phone: req.body?.phone ? String(req.body.phone) : undefined,
    linkedin: req.body?.linkedin ? String(req.body.linkedin) : undefined,
    source: "Career site",
    stage: job.stages[0] ?? "Sourced",
    resume: resumeRef,
    consentAt: new Date(),
  });
  res.status(201).json({ succeeded: true, data: { id: appDoc.externalId, stage: appDoc.stage } });
});
