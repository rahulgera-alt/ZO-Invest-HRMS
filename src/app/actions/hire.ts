"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson, backendUpload } from "@/lib/backend";
import { deptMap, getCoreState, getLifecycleState, locMap } from "@/lib/api-store";
import type * as T from "@/lib/types";
import { requirePeopleAdmin, requireViewer, type Viewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { autoClose } from "@/lib/inbox";
import { saveUpload } from "@/lib/files";
import { hrIds, logActivity, notify } from "@/lib/notify";
import { canSeeApplication, canSeeJob, duplicatesOf, getHireSettings, handToPreboarding, isHireAdmin, nextJobCode } from "@/lib/hire";
import { ARCHIVED, HIRED, PREBOARDING, hireSettings } from "@/lib/hire-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";

type Res = { ok?: string; error?: string; id?: string };
const done = (ok: string, id?: string): Res => { revalidatePath("/", "layout"); return { ok, id }; };
const bad = (e: z.ZodError): Res => ({ error: e.issues[0]?.message ?? "Check the form." });
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optId = z.string().min(1).nullable();
const me = (v: Viewer) => ({ id: v.id, name: v.name });
const EMP = z.enum(["full_time", "intern", "contract", "consultant"]);

async function job(id: string) {
  const { jobs } = await getLifecycleState();
  return jobs.find((j) => j.id === id) ?? null;
}
async function app(id: string) {
  const { applications, jobs } = await getLifecycleState();
  const a = applications.find((x) => x.id === id);
  if (!a) return null;
  const j = jobs.find((x) => x.id === a.jobId);
  return j ? { a, j } : null;
}
async function workable(id: string) {
  const v = await requireViewer();
  const x = await app(id);
  if (!x || !canSeeJob(v, x.j)) return null;
  return { v, ...x };
}

/* ───────── Requisitions ───────── */

const Req = z.object({
  title: z.string().trim().min(2, "Enter the job title").max(120),
  departmentId: optId, locationId: optId, employmentType: EMP,
  openings: z.number().int().min(1, "At least 1 opening").max(200),
  budgetMin: z.number().int().min(0).nullable(), budgetMax: z.number().int().min(0).nullable(),
  dueDate: Day, kind: z.enum(["new", "backfill"]), replacingId: optId,
  justification: z.string().trim().min(10, "Say why this hire is needed (10+ characters)").max(2000),
  hiringManagerId: optId,
});

export async function saveRequisition(input: unknown): Promise<Res> {
  const v = await requireViewer();
  if (!v.isManager && !v.isPeopleAdmin) return { error: "Only managers and HR can raise a requisition." };
  const p = Req.safeParse(input);
  if (!p.success) return bad(p.error);
  const a = p.data;
  if (a.dueDate < todayIST()) return { error: "The hiring due date can't be in the past." };
  if (a.budgetMin != null && a.budgetMax != null && a.budgetMin > a.budgetMax) return { error: "The budget's minimum is above its maximum." };
  if (a.kind === "backfill" && !a.replacingId) return { error: "Pick who this backfill replaces." };
  const auto = isHireAdmin(v);
  const { departments, locations } = await getCoreState();
  const r = await backendJson<{ externalId: string }>("POST", "/api/hrms/hire/requisitions", {
    title: a.title,
    department: a.departmentId ? deptMap(departments).get(a.departmentId)?.name : undefined,
    location: a.locationId ? locMap(locations).get(a.locationId)?.name : undefined,
    employmentType: a.employmentType, openings: a.openings,
    budgetMin: a.budgetMin ?? undefined, budgetMax: a.budgetMax ?? undefined,
    dueDate: a.dueDate, kind: a.kind, justification: a.justification,
    hiringManagerId: a.hiringManagerId ?? v.id,
  });
  if (auto) {
    await backendJson("PATCH", `/api/hrms/hire/requisitions/${encodeURIComponent(r.externalId)}`, { status: "approved", decisionNote: "Raised by HR" });
  }
  await logActivity(`requisition:${r.externalId}`, me(v), "Raised the requisition", `${a.openings} × ${a.title}, due ${fD(a.dueDate)}`);
  if (!auto) {
    await backendJson("POST", "/api/hrms/inbox", {
      kind: "hire.requisition", title: `Approve requisition: ${a.openings} × ${a.title}`, body: `Raised by ${v.name}. Hiring due ${fD(a.dueDate)}.`,
      assigneeRole: "admin", subjectId: v.id, link: `/hire/requisitions/${r.externalId}`, dedupeKey: `requisition:${r.externalId}`,
    });
    await notify(await hrIds(), { title: `New requisition from ${v.name}`, body: `${a.openings} × ${a.title}`, link: `/hire/requisitions/${r.externalId}`, ref: `requisition:${r.externalId}` }, me(v));
  }
  return done(auto ? "Requisition raised and approved." : "Requisition sent to HR for approval.", r.externalId);
}

export async function decideRequisition(id: string, approve: boolean, note: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const { requisitions } = await getLifecycleState();
  const r = requisitions.find((x) => x.id === id);
  if (!r || r.status !== "pending") return { error: "This requisition isn't waiting for approval." };
  if (!approve && note.trim().length < 3) return { error: "Say why it is rejected." };
  await backendJson("PATCH", `/api/hrms/hire/requisitions/${encodeURIComponent(r.id)}`, { status: approve ? "approved" : "rejected", decisionNote: note.trim() || undefined });
  await autoClose(`requisition:${r.id}`, v.id, approve ? "Approved" : "Rejected");
  await logActivity(`requisition:${r.id}`, me(v), approve ? "Approved" : "Rejected", note.trim() || null);
  await notify([r.requestedById, r.hiringManagerId], { title: `Requisition ${approve ? "approved" : "rejected"}: ${r.title}`, body: note.trim() || (approve ? "HR will start hiring." : null), link: `/hire/requisitions/${r.id}`, ref: `requisition:${r.id}` }, me(v));
  return done(approve ? "Requisition approved. Start hiring from Jobs." : "Requisition rejected.");
}

export async function closeRequisition(id: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const { requisitions } = await getLifecycleState();
  const r = requisitions.find((x) => x.id === id);
  if (!r || ["closed", "filled", "rejected"].includes(r.status)) return { error: "This requisition is already closed." };
  await backendJson("PATCH", `/api/hrms/hire/requisitions/${encodeURIComponent(r.id)}`, { status: "closed" });
  await autoClose(`requisition:${r.id}`, v.id, "Closed");
  await logActivity(`requisition:${r.id}`, me(v), "Closed the requisition");
  return done("Requisition closed.");
}

/* ───────── Jobs ───────── */

const JobSchema = z.object({
  id: z.string().min(1).nullable(),
  requisitionId: optId,
  title: z.string().trim().min(2, "Enter the job title").max(120),
  departmentId: optId, locationId: optId, employmentType: EMP,
  openings: z.number().int().min(1, "At least 1 opening").max(200),
  targetDate: Day.or(z.literal("")),
  experience: z.string().trim().max(60), salaryRange: z.string().trim().max(60),
  description: z.string().trim().max(10000),
  stages: z.array(z.string().trim().min(1).max(40)).min(1, "Keep at least one stage").max(20, "Keep it to 20 stages"),
  scorecard: z.array(z.string().trim().min(1).max(60)).max(12),
  hiringManagerId: optId, recruiterId: optId, team: z.array(z.string().min(1)).max(30),
  visibility: z.enum(["online", "offline", "confidential"]), internal: z.boolean(),
});

export async function saveJob(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = JobSchema.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, ...a } = p.data;
  const stages = [...new Set(a.stages)].filter((s) => ![PREBOARDING, HIRED, ARCHIVED].includes(s));
  if (!stages.length) return { error: "Keep at least one stage before Preboarding." };
  const [{ jobs, applications, requisitions }, { departments, locations }] = await Promise.all([getLifecycleState(), getCoreState()]);
  const payload = {
    title: a.title, requisitionId: a.requisitionId ?? undefined,
    department: a.departmentId ? deptMap(departments).get(a.departmentId)?.name : undefined,
    location: a.locationId ? locMap(locations).get(a.locationId)?.name : undefined,
    employmentType: a.employmentType, openings: a.openings, stages, scorecard: a.scorecard, description: a.description,
    targetDate: a.targetDate || undefined, experience: a.experience || undefined, salaryRange: a.salaryRange || undefined,
    hiringManagerId: a.hiringManagerId ?? undefined, recruiterId: a.recruiterId ?? undefined,
    visibility: a.visibility, internal: a.internal, team: [...new Set(a.team)],
  };
  if (id) {
    const j = jobs.find((x) => x.id === id);
    if (!j) return { error: "Job not found." };
    const used = applications.filter((u) => u.jobId === id).map((u) => u.stage);
    const gone = [...new Set(used)].filter((s) => ![...stages, PREBOARDING, HIRED, ARCHIVED].includes(s));
    if (gone.length) return { error: `Candidates are still in ${gone.join(", ")}. Move them before removing that stage.` };
    await backendJson("PATCH", `/api/hrms/hire/jobs/${encodeURIComponent(id)}`, payload);
    await logActivity(`job:${id}`, me(v), "Updated the job");
    return done("Job saved.", id);
  }
  if (a.requisitionId) {
    const r = requisitions.find((x) => x.id === a.requisitionId);
    if (!r || r.status !== "approved") return { error: "Only an approved requisition can start hiring." };
    if (jobs.some((x) => x.requisitionId === r.id)) return { error: "This requisition already has a job." };
  }
  const code = await nextJobCode();
  const j = await backendJson<{ externalId: string }>("POST", "/api/hrms/hire/jobs", { ...payload, code });
  await backendJson("PATCH", `/api/hrms/hire/jobs/${encodeURIComponent(j.externalId)}`, {
    hiringManagerId: a.hiringManagerId ?? undefined, recruiterId: a.recruiterId ?? undefined, team: [...new Set(a.team)],
  });
  await logActivity(`job:${j.externalId}`, me(v), "Created the job", a.requisitionId ? `From requisition ${a.requisitionId}` : null);
  if (a.requisitionId) await logActivity(`requisition:${a.requisitionId}`, me(v), "Started hiring", `${code} · ${a.title}`);
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "job", j.externalId, `Created job ${code} ${a.title}`);
  await notify([a.hiringManagerId, a.recruiterId, ...a.team], { title: `You're on the hiring team for ${a.title}`, body: `${code} · ${a.openings} opening${a.openings === 1 ? "" : "s"}`, link: `/hire/jobs/${j.externalId}`, ref: `job:${j.externalId}` }, me(v));
  return done(`Job ${code} created.`, j.externalId);
}

export async function setJobState(id: string, patch: { status?: "open" | "on_hold" | "closed"; visibility?: "online" | "offline" | "confidential"; priority?: boolean; internal?: boolean }): Promise<Res> {
  const v = await requirePeopleAdmin();
  const j = await job(id);
  if (!j) return { error: "Job not found." };
  const set: Record<string, unknown> = {};
  if (patch.status && ["open", "on_hold", "closed"].includes(patch.status)) set.status = patch.status;
  if (patch.visibility && ["online", "offline", "confidential"].includes(patch.visibility)) set.visibility = patch.visibility;
  if (typeof patch.priority === "boolean") set.priority = patch.priority;
  if (typeof patch.internal === "boolean") set.internal = patch.internal;
  if (!Object.keys(set).length) return { error: "Nothing to change." };
  await backendJson("PATCH", `/api/hrms/hire/jobs/${encodeURIComponent(j.id)}`, set);
  if (set.status === "closed" && j.requisitionId) {
    const { requisitions } = await getLifecycleState();
    const r = requisitions.find((x) => x.id === j.requisitionId);
    if (r && r.status === "approved") await backendJson("PATCH", `/api/hrms/hire/requisitions/${encodeURIComponent(r.id)}`, { status: "closed" });
  }
  await logActivity(`job:${j.id}`, me(v), set.status ? `Status: ${String(set.status).replace("_", " ")}` : set.visibility ? `Visibility: ${String(set.visibility)}` : typeof patch.internal === "boolean" ? (patch.internal ? "Listed under Internal jobs" : "Removed from Internal jobs") : set.priority ? "Marked priority" : "Removed priority");
  return done("Job updated.");
}

/* ───────── Candidates (applications) ───────── */

const Cand = z.object({
  jobId: z.string().min(1),
  firstName: z.string().trim().min(1, "Enter the first name").max(80), lastName: z.string().trim().max(80),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email")),
  phone: z.string().trim().max(20).refine((s) => !s || /^[+\d][\d\s-]{6,}$/.test(s), "Enter a valid phone number"),
  currentCompany: z.string().trim().max(120), currentTitle: z.string().trim().max(120), experienceYears: z.string().trim().max(10),
  currentCtc: z.string().trim().max(30), expectedCtc: z.string().trim().max(30),
  noticeDays: z.string().trim().regex(/^\d{0,3}$/, "Notice period is in days"),
  linkedin: z.string().trim().max(200), source: z.string().trim().min(1).max(40),
});
const fdObj = (fd: FormData, keys: string[]) => Object.fromEntries(keys.map((k) => [k, String(fd.get(k) ?? "")]));
const CAND_KEYS = ["firstName", "lastName", "email", "phone", "currentCompany", "currentTitle", "experienceYears", "currentCtc", "expectedCtc", "noticeDays", "linkedin", "source"];

async function createApplication(j: T.Job, a: z.infer<typeof Cand>, extra: { resumeFileId: string | null; referredById?: string | null; ownerId?: string | null; consent?: boolean }, actor: { id: string | null; name: string }) {
  const s = await getHireSettings();
  const dups = await duplicatesOf({ email: a.email, phone: a.phone });
  const same = dups.find((d) => d.a.jobId === j.id);
  if (same && same.a.stage !== ARCHIVED) return { error: "This person is already in this job's pipeline." };
  if (same && same.a.stage === ARCHIVED && s.coolOffDays && Date.now() - same.a.stageAt.getTime() < s.coolOffDays * 86400000)
    return { error: `This person was archived from this job less than ${s.coolOffDays} days ago (reapplication cool-off).` };
  const row = await backendJson<{ externalId: string }>("POST", "/api/hrms/hire/applications", {
    jobId: j.id, firstName: a.firstName, lastName: a.lastName, email: a.email, phone: a.phone || undefined,
    currentCompany: a.currentCompany || undefined, currentTitle: a.currentTitle || undefined, experienceYears: a.experienceYears || undefined,
    currentCtc: a.currentCtc || undefined, expectedCtc: a.expectedCtc || undefined, noticeDays: a.noticeDays ? Number(a.noticeDays) : undefined, linkedin: a.linkedin || undefined,
    source: a.source, stage: j.stages[0], resumeFileId: extra.resumeFileId ?? undefined, referredBy: extra.referredById ?? undefined, ownerId: extra.ownerId ?? j.recruiterId ?? undefined,
  });
  await logActivity(`application:${row.externalId}`, actor, "Added to the pipeline", `${j.code} · ${a.source}${dups.length ? ` · also in ${dups.length} other application${dups.length === 1 ? "" : "s"}` : ""}`);
  return { row, dups: dups.length };
}

export async function addCandidate(fd: FormData): Promise<Res> {
  const v = await requireViewer();
  const j = await job(String(fd.get("jobId") ?? "").trim());
  if (!j || !canSeeJob(v, j)) return { error: "Job not found." };
  if (j.status !== "open") return { error: "This job isn't open." };
  const p = Cand.safeParse({ ...fdObj(fd, CAND_KEYS), jobId: j.id });
  if (!p.success) return bad(p.error);
  const f = fd.get("resume");
  const fileId = f && typeof f !== "string" && f.size ? await saveUpload(f, v.id) : null;
  if (fileId && typeof fileId === "object") return { error: fileId.error };
  const r = await createApplication(j, p.data, { resumeFileId: fileId, ownerId: v.id, consent: fd.get("consent") === "on" }, me(v));
  if ("error" in r) return { error: r.error };
  return done(r.dups ? `Candidate added. Note: they are also in ${r.dups} other application${r.dups === 1 ? "" : "s"} (see Duplicates).` : "Candidate added.", r.row.externalId);
}

export async function importFromPool(jobId: string, ids: string[]): Promise<Res> {
  const v = await requireViewer();
  const j = await job(jobId);
  if (!j || !canSeeJob(v, j)) return { error: "Job not found." };
  if (j.status !== "open") return { error: "This job isn't open." };
  let n = 0; let last: string | undefined;
  for (const id of ids.slice(0, 50)) {
    const x = await app(id);
    if (!x || !x.a.talentPool || !canSeeJob(v, x.j)) { last = "Candidate not found in the talent pool."; continue; }
    const a = x.a;
    const r = await createApplication(j, {
      jobId: j.id, firstName: a.firstName, lastName: a.lastName, email: a.email, phone: a.phone ?? "", currentCompany: a.currentCompany ?? "", currentTitle: a.currentTitle ?? "",
      experienceYears: a.experienceYears ?? "", currentCtc: a.currentCtc ?? "", expectedCtc: a.expectedCtc ?? "", noticeDays: a.noticeDays == null ? "" : String(a.noticeDays), linkedin: a.linkedin ?? "", source: a.source,
    }, { resumeFileId: a.resumeFileId, referredById: a.referredById, ownerId: v.id }, me(v));
    if ("error" in r) { last = r.error; continue; }
    n++;
  }
  return n ? done(`${n} candidate${n === 1 ? "" : "s"} imported from the talent pool.${last ? ` Some were skipped: ${last}` : ""}`) : { error: last ?? "Pick someone to import." };
}

export async function moveStage(id: string, stage: string): Promise<Res> {
  const x = await workable(id);
  if (!x) return { error: "Candidate not found." };
  const { v, a, j } = x;
  if ([HIRED, ARCHIVED].includes(a.stage)) return { error: a.stage === HIRED ? "This candidate is already hired." : "Restore the candidate first." };
  if (a.stage === PREBOARDING) return { error: "The candidate is in preboarding. Continue in Org > Onboarding." };
  if (stage === HIRED) return { error: "Hire from Org > Onboarding > Preboarding with “Add as employee”." };
  if (stage === PREBOARDING) {
    if (!isHireAdmin(v)) return { error: "Only HR can move a candidate to preboarding." };
    const cid = await handToPreboarding(a, j, me(v));
    await notify([j.hiringManagerId, j.recruiterId, ...(await hrIds())], { title: `${a.firstName} ${a.lastName} moved to preboarding`, body: `${j.code} · ${j.title}. Create the offer in Org > Onboarding.`, link: `/org/onboarding/candidates/${cid}`, ref: `application:${a.id}` }, me(v));
    return done("Moved to Preboarding. Create the offer in Org > Onboarding > Preboarding.", cid);
  }
  if (!j.stages.includes(stage)) return { error: "That stage isn't in this job's hiring flow." };
  if (stage === a.stage) return { ok: "Already in that stage." };
  await backendJson("PATCH", `/api/hrms/hire/applications/${encodeURIComponent(a.id)}`, { stage });
  await logActivity(`application:${a.id}`, me(v), `Moved to ${stage}`, `From ${a.stage}`);
  return done(`Moved to ${stage}.`);
}

export async function bulkMove(ids: string[], stage: string): Promise<Res> {
  let n = 0; let last: string | undefined;
  for (const id of ids.slice(0, 100)) { const r = await moveStage(id, stage); if (r.error) last = r.error; else n++; }
  return n ? done(`${n} candidate${n === 1 ? "" : "s"} moved to ${stage}.${last ? ` Some were skipped: ${last}` : ""}`) : { error: last ?? "Nothing moved." };
}

export async function archiveApplication(id: string, reason: string, pool: boolean): Promise<Res> {
  const x = await workable(id);
  if (!x) return { error: "Candidate not found." };
  const { v, a } = x;
  if (a.stage === HIRED) return { error: "A hired candidate can't be archived." };
  if (a.stage === PREBOARDING) return { error: "This candidate is in preboarding. Archive them in Org > Onboarding." };
  if (reason.trim().length < 3) return { error: "Pick a reason." };
  await backendJson("PATCH", `/api/hrms/hire/applications/${encodeURIComponent(a.id)}`, { stage: ARCHIVED, archiveReason: reason.trim(), talentPool: pool ? true : Boolean(a.talentPool) });
  await logActivity(`application:${a.id}`, me(v), "Archived", `${reason.trim()}${pool ? " · added to Talent Pool" : ""}`);
  return done("Candidate archived.");
}

export async function bulkArchive(ids: string[], reason: string): Promise<Res> {
  let n = 0;
  for (const id of ids.slice(0, 100)) if (!(await archiveApplication(id, reason, false)).error) n++;
  return n ? done(`${n} candidate${n === 1 ? "" : "s"} archived.`) : { error: "Nothing archived." };
}

export async function restoreApplication(id: string): Promise<Res> {
  const x = await workable(id);
  if (!x) return { error: "Candidate not found." };
  if (x.a.stage !== ARCHIVED) return { error: "Only archived candidates can be restored." };
  if (x.j.status !== "open") return { error: "The job is no longer open." };
  await backendJson("PATCH", `/api/hrms/hire/applications/${encodeURIComponent(x.a.id)}`, { stage: x.j.stages[0], archiveReason: null });
  await logActivity(`application:${x.a.id}`, me(x.v), "Restored", `Back to ${x.j.stages[0]}`);
  return done(`Restored to ${x.j.stages[0]}.`);
}

export async function bulkRestore(ids: string[]): Promise<Res> {
  let n = 0; let last: string | undefined;
  for (const id of ids.slice(0, 100)) { const r = await restoreApplication(id); if (r.error) last = r.error; else n++; }
  return n ? done(`${n} candidate${n === 1 ? "" : "s"} rolled back.${last ? ` Some were skipped: ${last}` : ""}`) : { error: last ?? "Nothing to roll back." };
}

export async function setTalentPool(id: string, on: boolean): Promise<Res> {
  const x = await workable(id);
  if (!x) return { error: "Candidate not found." };
  await backendJson("PATCH", `/api/hrms/hire/applications/${encodeURIComponent(x.a.id)}`, { talentPool: on });
  await logActivity(`application:${x.a.id}`, me(x.v), on ? "Added to Talent Pool" : "Removed from Talent Pool");
  return done(on ? "Added to the Talent Pool." : "Removed from the Talent Pool.");
}

export async function setTags(id: string, tags: string[]): Promise<Res> {
  const x = await workable(id);
  if (!x) return { error: "Candidate not found." };
  const clean = [...new Set(tags.map((s) => String(s).trim()).filter(Boolean))].slice(0, 10).map((s) => s.slice(0, 30));
  await backendJson("PATCH", `/api/hrms/hire/applications/${encodeURIComponent(x.a.id)}`, { tags: clean });
  return done("Tags saved.");
}

export async function commentApplication(id: string, text: string): Promise<Res> {
  const v = await requireViewer();
  const x = await app(id);
  if (!x || !(await canSeeApplication(v, x.a, x.j))) return { error: "Candidate not found." };
  if (text.trim().length < 2) return { error: "Write a comment." };
  await logActivity(`application:${x.a.id}`, me(v), "Commented", text.trim().slice(0, 2000));
  return done("Comment added.");
}

/* ───────── Interviews and scorecards ───────── */

const Iv = z.object({
  applicationId: z.string().min(1), date: Day, time: z.string().regex(/^\d{2}:\d{2}$/, "Pick a time"),
  minutes: z.number().int().min(15).max(480), mode: z.enum(["video", "in_person", "phone"]), where: z.string().trim().max(300),
  interviewerIds: z.array(z.string().min(1)).min(1, "Pick at least one interviewer").max(8),
});

export async function scheduleInterview(input: unknown): Promise<Res> {
  const p = Iv.safeParse(input);
  if (!p.success) return bad(p.error);
  const x = await workable(p.data.applicationId);
  if (!x) return { error: "Candidate not found." };
  const { v, a, j } = x;
  if (!j.stages.includes(a.stage)) return { error: "Interviews are scheduled while the candidate is in the hiring flow." };
  const startsAt = new Date(`${p.data.date}T${p.data.time}:00+05:30`);
  if (startsAt.getTime() < Date.now() - 3600000) return { error: "Pick a time in the future." };
  const interviewerIds = [...new Set(p.data.interviewerIds)];
  const iv = await backendJson<{ externalId: string }>("POST", "/api/hrms/hire/interviews", {
    applicationId: a.id, stage: a.stage, startsAt: startsAt.toISOString(), minutes: p.data.minutes, mode: p.data.mode, where: p.data.where || undefined, interviewerIds,
  });
  const name = `${a.firstName} ${a.lastName}`.trim();
  const when = `${fD(p.data.date)}, ${p.data.time}`;
  for (const id of interviewerIds) {
    await backendJson("POST", "/api/hrms/inbox", {
      kind: "hire.feedback", title: `Interview feedback: ${name}`, body: `${a.stage} for ${j.title} · ${when}. Fill the scorecard after the interview.`,
      assigneeId: id, link: `/hire/candidates/${a.id}?iv=${iv.externalId}`, dedupeKey: `feedback:${iv.externalId}:${id}`,
    });
  }
  await notify(interviewerIds, { title: `Interview scheduled: ${name}`, body: `${a.stage} for ${j.title} · ${when}${p.data.where ? ` · ${p.data.where}` : ""}`, link: `/hire/candidates/${a.id}?iv=${iv.externalId}`, ref: `application:${a.id}` }, me(v), true);
  await logActivity(`application:${a.id}`, me(v), `Scheduled ${a.stage}`, `${when} · ${interviewerIds.length} interviewer${interviewerIds.length === 1 ? "" : "s"}`);
  return done("Interview scheduled. Interviewers were notified.", iv.externalId);
}

export async function cancelInterview(id: string): Promise<Res> {
  const v = await requireViewer();
  const { interviews } = await getLifecycleState();
  const iv = interviews.find((x) => x.id === id);
  if (!iv || iv.status !== "scheduled") return { error: "This interview can't be cancelled." };
  const x = await workable(iv.applicationId);
  if (!x) return { error: "Interview not found." };
  await backendJson("PATCH", `/api/hrms/hire/interviews/${encodeURIComponent(iv.id)}`, { status: "cancelled" });
  for (const i of iv.interviewerIds) await autoClose(`feedback:${iv.id}:${i}`, v.id, "Interview cancelled");
  await notify(iv.interviewerIds, { title: `Interview cancelled: ${x.a.firstName} ${x.a.lastName}`, link: `/hire/candidates/${x.a.id}`, ref: `application:${x.a.id}` }, me(v));
  await logActivity(`application:${x.a.id}`, me(v), `Cancelled ${iv.stage} interview`);
  return done("Interview cancelled.");
}

const Score = z.object({
  interviewId: z.string().min(1),
  ratings: z.record(z.string(), z.number().int().min(1).max(5)),
  recommendation: z.enum(["strong_yes", "yes", "no", "strong_no"]),
  notes: z.string().trim().min(10, "Add a few lines on how it went (10+ characters)").max(4000),
});

export async function submitScorecard(input: unknown): Promise<Res> {
  const v = await requireViewer();
  const p = Score.safeParse(input);
  if (!p.success) return bad(p.error);
  const { interviews, scorecards } = await getLifecycleState();
  const iv = interviews.find((x) => x.id === p.data.interviewId);
  if (!iv || iv.status === "cancelled") return { error: "Interview not found." };
  if (!iv.interviewerIds.includes(v.id)) return { error: "Only the interviewers can fill this scorecard." };
  const x = await app(iv.applicationId);
  if (!x) return { error: "Candidate not found." };
  const crit = x.j.scorecard.length ? x.j.scorecard : (await getHireSettings()).scorecard;
  if (crit.some((c) => !p.data.ratings[c])) return { error: "Rate every criterion." };
  const ratings = Object.fromEntries(crit.map((c) => [c, p.data.ratings[c]]));
  await backendJson("POST", "/api/hrms/hire/scorecards", {
    interviewId: iv.id, applicationId: iv.applicationId, ratings, recommendation: p.data.recommendation, notes: p.data.notes,
  });
  await autoClose(`feedback:${iv.id}:${v.id}`, v.id, "Scorecard submitted");
  const count = new Set([...scorecards.filter((sc) => sc.interviewId === iv.id).map((sc) => sc.interviewerId), v.id]).size;
  if (count >= iv.interviewerIds.length) await backendJson("PATCH", `/api/hrms/hire/interviews/${encodeURIComponent(iv.id)}`, { status: "done" });
  await logActivity(`application:${iv.applicationId}`, me(v), `Submitted ${iv.stage} scorecard`, p.data.recommendation.replace("_", " "));
  await notify([x.j.recruiterId, x.j.hiringManagerId], { title: `Feedback in: ${x.a.firstName} ${x.a.lastName}`, body: `${v.name} · ${iv.stage} · ${p.data.recommendation.replace("_", " ")}`, link: `/hire/candidates/${x.a.id}`, ref: `application:${x.a.id}` }, me(v));
  return done("Scorecard submitted.");
}

/* ───────── Career site (unauthenticated public backend routes) and referrals ───────── */

export async function careerApply(fd: FormData): Promise<Res> {
  if (String(fd.get("website") ?? "")) return { ok: "Thanks! Your application is in." };
  const jobId = String(fd.get("jobId") ?? "").trim();
  if (!jobId) return { error: "This job is no longer open." };
  if (fd.get("consent") !== "on") return { error: "Please agree to how we use your details." };
  const p = Cand.safeParse({ ...fdObj(fd, CAND_KEYS), source: "Career site", jobId });
  if (!p.success) return bad(p.error);
  const f = fd.get("resume");
  if (!f || typeof f === "string" || !f.size) return { error: "Attach your resume." };
  try {
    const up = await backendUpload<{ id: string }>("/api/hrms/public/careers/resume", f, undefined, f.name, { skipAuth: true });
    await backendJson("POST", `/api/hrms/public/careers/${encodeURIComponent(jobId)}/apply`, { ...p.data, resumeFileId: up.id }, { skipAuth: true });
    return { ok: "Thanks! Your application is in. We'll be in touch." };
  } catch (e) {
    return { error: (e as Error).message || "Could not submit your application." };
  }
}

export async function referCandidate(fd: FormData): Promise<Res> {
  const v = await requireViewer();
  const j = await job(String(fd.get("jobId") ?? "").trim());
  if (!j || j.status !== "open" || !j.internal || j.visibility === "confidential") return { error: "This job isn't open for referrals." };
  const p = Cand.safeParse({ ...fdObj(fd, CAND_KEYS), source: "Employee referral", jobId: j.id });
  if (!p.success) return bad(p.error);
  const { employees } = await getCoreState();
  const self = employees.some((e) => e.email?.toLowerCase() === p.data.email || e.personalEmail?.toLowerCase() === p.data.email);
  if (self) return { error: "This person already works here." };
  const f = fd.get("resume");
  const fileId = f && typeof f !== "string" && f.size ? await saveUpload(f, v.id) : null;
  if (fileId && typeof fileId === "object") return { error: fileId.error };
  const r = await createApplication(j, p.data, { resumeFileId: fileId, referredById: v.id }, me(v));
  if ("error" in r) return { error: r.error };
  await logActivity(`application:${r.row.externalId}`, me(v), "Referred", String(fd.get("why") ?? "").trim().slice(0, 1000) || null);
  await notify([j.recruiterId, ...(j.recruiterId ? [] : await hrIds())], { title: `New referral from ${v.name}`, body: `${p.data.firstName} ${p.data.lastName} for ${j.title}`, link: `/hire/candidates/${r.row.externalId}`, ref: `application:${r.row.externalId}` }, me(v));
  return done("Thanks for the referral! HR will review it.", r.row.externalId);
}

/* ───────── Settings ───────── */

export async function saveHireSettings(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = hireSettings.safeParse(input);
  if (!p.success) return bad(p.error);
  const clash = p.data.stages.find((s) => [PREBOARDING, HIRED, ARCHIVED].includes(s));
  if (clash) return { error: `“${clash}” is a fixed stage; leave it out of the flow.` };
  await backendJson("PUT", "/api/hrms/settings/hire", { value: p.data });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "settings", "hire", "Updated Hire settings");
  return done("Hire settings saved.");
}
