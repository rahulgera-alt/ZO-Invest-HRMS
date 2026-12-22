"use server";
import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requirePeopleAdmin, requireViewer, type Viewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { autoClose } from "@/lib/inbox";
import { saveUpload } from "@/lib/files";
import { hrIds, logActivity, notify } from "@/lib/notify";
import { canSeeJob, duplicatesOf, getHireSettings, handToPreboarding, isHireAdmin, nextJobCode } from "@/lib/hire";
import { ARCHIVED, HIRED, PREBOARDING, hireSettings } from "@/lib/hire-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";

type Res = { ok?: string; error?: string; id?: number };
const done = (ok: string, id?: number): Res => { revalidatePath("/", "layout"); return { ok, id }; };
const bad = (e: z.ZodError): Res => ({ error: e.issues[0]?.message ?? "Check the form." });
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optId = z.number().int().positive().nullable();
const me = (v: Viewer) => ({ id: v.id, name: v.name });
const EMP = z.enum(["full_time", "intern", "contract", "consultant"]);

async function job(id: number) {
  const db = await getDb();
  const [j] = await db.select().from(t.jobs).where(eq(t.jobs.id, Number(id)));
  return j ?? null;
}
async function app(id: number) {
  const db = await getDb();
  const [a] = await db.select().from(t.applications).where(eq(t.applications.id, Number(id)));
  if (!a) return null;
  const j = await job(a.jobId);
  return j ? { a, j } : null;
}
/** Hiring team or HR may work an application. */
async function workable(id: number) {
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

/** Raise a requisition (managers and HR). HR's own requisitions are approved straight away. */
export async function saveRequisition(input: unknown): Promise<Res> {
  const v = await requireViewer();
  if (!v.isManager && !v.isPeopleAdmin) return { error: "Only managers and HR can raise a requisition." };
  const p = Req.safeParse(input);
  if (!p.success) return bad(p.error);
  const a = p.data;
  if (a.dueDate < todayIST()) return { error: "The hiring due date can't be in the past." };
  if (a.budgetMin != null && a.budgetMax != null && a.budgetMin > a.budgetMax) return { error: "The budget's minimum is above its maximum." };
  if (a.kind === "backfill" && !a.replacingId) return { error: "Pick who this backfill replaces." };
  const db = await getDb();
  const auto = isHireAdmin(v);
  const [r] = await db.insert(t.requisitions).values({
    ...a, replacingId: a.kind === "backfill" ? a.replacingId : null, hiringManagerId: a.hiringManagerId ?? v.id, requestedById: v.id,
    status: auto ? "approved" : "pending", decidedById: auto ? v.id : null, decidedAt: auto ? new Date() : null, decisionNote: auto ? "Raised by HR" : null,
  }).returning();
  await logActivity(`requisition:${r.id}`, me(v), "Raised the requisition", `${a.openings} × ${a.title}, due ${fD(a.dueDate)}`);
  if (!auto) {
    await db.insert(t.inboxItems).values({
      kind: "hire.requisition", title: `Approve requisition: ${a.openings} × ${a.title}`, body: `Raised by ${v.name}. Hiring due ${fD(a.dueDate)}.`,
      assigneeRole: "admin", subjectId: v.id, link: `/hire/requisitions/${r.id}`, dedupeKey: `requisition:${r.id}`,
    }).onConflictDoNothing();
    await notify(await hrIds(), { title: `New requisition from ${v.name}`, body: `${a.openings} × ${a.title}`, link: `/hire/requisitions/${r.id}`, ref: `requisition:${r.id}` }, me(v));
  }
  return done(auto ? "Requisition raised and approved." : "Requisition sent to HR for approval.", r.id);
}

export async function decideRequisition(id: number, approve: boolean, note: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [r] = await db.select().from(t.requisitions).where(eq(t.requisitions.id, Number(id)));
  if (!r || r.status !== "pending") return { error: "This requisition isn't waiting for approval." };
  if (!approve && note.trim().length < 3) return { error: "Say why it is rejected." };
  await db.update(t.requisitions).set({ status: approve ? "approved" : "rejected", decidedById: v.id, decidedAt: new Date(), decisionNote: note.trim() || null }).where(eq(t.requisitions.id, r.id));
  await autoClose(`requisition:${r.id}`, v.id, approve ? "Approved" : "Rejected");
  await logActivity(`requisition:${r.id}`, me(v), approve ? "Approved" : "Rejected", note.trim() || null);
  await notify([r.requestedById, r.hiringManagerId], { title: `Requisition ${approve ? "approved" : "rejected"}: ${r.title}`, body: note.trim() || (approve ? "HR will start hiring." : null), link: `/hire/requisitions/${r.id}`, ref: `requisition:${r.id}` }, me(v));
  return done(approve ? "Requisition approved. Start hiring from Jobs." : "Requisition rejected.");
}

export async function closeRequisition(id: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [r] = await db.select().from(t.requisitions).where(eq(t.requisitions.id, Number(id)));
  if (!r || ["closed", "filled", "rejected"].includes(r.status)) return { error: "This requisition is already closed." };
  await db.update(t.requisitions).set({ status: "closed" }).where(eq(t.requisitions.id, r.id));
  await autoClose(`requisition:${r.id}`, v.id, "Closed");
  await logActivity(`requisition:${r.id}`, me(v), "Closed the requisition");
  return done("Requisition closed.");
}

/* ───────── Jobs ───────── */

const Job = z.object({
  id: z.number().int().positive().nullable(),
  requisitionId: optId,
  title: z.string().trim().min(2, "Enter the job title").max(120),
  departmentId: optId, locationId: optId, employmentType: EMP,
  openings: z.number().int().min(1, "At least 1 opening").max(200),
  targetDate: Day.or(z.literal("")),
  experience: z.string().trim().max(60), salaryRange: z.string().trim().max(60),
  description: z.string().trim().max(10000),
  stages: z.array(z.string().trim().min(1).max(40)).min(1, "Keep at least one stage").max(20, "Keep it to 20 stages"),
  scorecard: z.array(z.string().trim().min(1).max(60)).max(12),
  hiringManagerId: optId, recruiterId: optId, team: z.array(z.number().int().positive()).max(30),
  visibility: z.enum(["online", "offline", "confidential"]), internal: z.boolean(),
});

/** Create or edit a job (Job Info + Hiring Setup + Publish Options). "Start hiring" passes the requisition. */
export async function saveJob(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Job.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, ...a } = p.data;
  const stages = [...new Set(a.stages)].filter((s) => ![PREBOARDING, HIRED, ARCHIVED].includes(s));
  if (!stages.length) return { error: "Keep at least one stage before Preboarding." };
  const row = { ...a, stages, targetDate: a.targetDate || null, experience: a.experience || null, salaryRange: a.salaryRange || null, internal: a.internal ? 1 : 0, team: [...new Set(a.team)] };
  const db = await getDb();
  if (id) {
    const j = await job(id);
    if (!j) return { error: "Job not found." };
    const used = await db.select({ stage: t.applications.stage }).from(t.applications).where(eq(t.applications.jobId, id));
    const gone = [...new Set(used.map((u) => u.stage))].filter((s) => ![...stages, PREBOARDING, HIRED, ARCHIVED].includes(s));
    if (gone.length) return { error: `Candidates are still in ${gone.join(", ")}. Move them before removing that stage.` };
    await db.update(t.jobs).set({ ...row, requisitionId: j.requisitionId }).where(eq(t.jobs.id, id));
    await logActivity(`job:${id}`, me(v), "Updated the job");
    return done("Job saved.", id);
  }
  if (a.requisitionId) {
    const [r] = await db.select().from(t.requisitions).where(eq(t.requisitions.id, a.requisitionId));
    if (!r || r.status !== "approved") return { error: "Only an approved requisition can start hiring." };
    const [used] = await db.select({ id: t.jobs.id }).from(t.jobs).where(eq(t.jobs.requisitionId, r.id));
    if (used) return { error: "This requisition already has a job." };
  }
  const code = await nextJobCode();
  const [j] = await db.insert(t.jobs).values({ ...row, code, createdById: v.id }).returning();
  await logActivity(`job:${j.id}`, me(v), "Created the job", a.requisitionId ? `From requisition #${a.requisitionId}` : null);
  if (a.requisitionId) await logActivity(`requisition:${a.requisitionId}`, me(v), "Started hiring", `${code} · ${a.title}`);
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "job", j.id, `Created job ${code} ${a.title}`);
  await notify([a.hiringManagerId, a.recruiterId, ...a.team], { title: `You're on the hiring team for ${a.title}`, body: `${code} · ${a.openings} opening${a.openings === 1 ? "" : "s"}`, link: `/hire/jobs/${j.id}`, ref: `job:${j.id}` }, me(v));
  return done(`Job ${code} created.`, j.id);
}

export async function setJobState(id: number, patch: { status?: "open" | "on_hold" | "closed"; visibility?: "online" | "offline" | "confidential"; priority?: boolean; internal?: boolean }): Promise<Res> {
  const v = await requirePeopleAdmin();
  const j = await job(id);
  if (!j) return { error: "Job not found." };
  const db = await getDb();
  const set: Partial<t.Job> = {};
  if (patch.status && ["open", "on_hold", "closed"].includes(patch.status)) set.status = patch.status;
  if (patch.visibility && ["online", "offline", "confidential"].includes(patch.visibility)) set.visibility = patch.visibility;
  if (typeof patch.priority === "boolean") set.priority = patch.priority ? 1 : 0;
  if (typeof patch.internal === "boolean") set.internal = patch.internal ? 1 : 0;
  if (!Object.keys(set).length) return { error: "Nothing to change." };
  await db.update(t.jobs).set(set).where(eq(t.jobs.id, j.id));
  if (set.status === "closed" && j.requisitionId) await db.update(t.requisitions).set({ status: "closed" }).where(and(eq(t.requisitions.id, j.requisitionId), eq(t.requisitions.status, "approved")));
  await logActivity(`job:${j.id}`, me(v), set.status ? `Status: ${set.status.replace("_", " ")}` : set.visibility ? `Visibility: ${set.visibility}` : typeof patch.internal === "boolean" ? (patch.internal ? "Listed under Internal jobs" : "Removed from Internal jobs") : set.priority ? "Marked priority" : "Removed priority");
  return done("Job updated.");
}

/* ───────── Candidates (applications) ───────── */

const Cand = z.object({
  jobId: z.number().int().positive(),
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

/** Shared by recruiters, the career site and referrals: duplicate and cool-off checks, then the first stage. */
async function createApplication(j: t.Job, a: z.infer<typeof Cand>, extra: { resumeFileId: number | null; referredById?: number | null; ownerId?: number | null; consent?: boolean }, actor: { id: number | null; name: string }) {
  const s = await getHireSettings();
  const dups = await duplicatesOf({ email: a.email, phone: a.phone });
  const same = dups.find((d) => d.a.jobId === j.id);
  if (same && same.a.stage !== ARCHIVED) return { error: "This person is already in this job's pipeline." };
  if (same && same.a.stage === ARCHIVED && s.coolOffDays && Date.now() - same.a.stageAt.getTime() < s.coolOffDays * 86400000)
    return { error: `This person was archived from this job less than ${s.coolOffDays} days ago (reapplication cool-off).` };
  const db = await getDb();
  const [row] = await db.insert(t.applications).values({
    jobId: j.id, firstName: a.firstName, lastName: a.lastName, email: a.email, phone: a.phone || null,
    currentCompany: a.currentCompany || null, currentTitle: a.currentTitle || null, experienceYears: a.experienceYears || null,
    currentCtc: a.currentCtc || null, expectedCtc: a.expectedCtc || null, noticeDays: a.noticeDays ? Number(a.noticeDays) : null, linkedin: a.linkedin || null,
    source: a.source, stage: j.stages[0], resumeFileId: extra.resumeFileId, referredById: extra.referredById ?? null, ownerId: extra.ownerId ?? j.recruiterId,
    consentAt: extra.consent ? new Date() : null,
  }).returning();
  await logActivity(`application:${row.id}`, actor, "Added to the pipeline", `${j.code} · ${a.source}${dups.length ? ` · also in ${dups.length} other application${dups.length === 1 ? "" : "s"}` : ""}`);
  return { row, dups: dups.length };
}

/** + Add Candidate on a job (recruiter or hiring team). */
export async function addCandidate(fd: FormData): Promise<Res> {
  const v = await requireViewer();
  const j = await job(Number(fd.get("jobId")));
  if (!j || !canSeeJob(v, j)) return { error: "Job not found." };
  if (j.status !== "open") return { error: "This job isn't open." };
  const p = Cand.safeParse({ ...fdObj(fd, CAND_KEYS), jobId: j.id });
  if (!p.success) return bad(p.error);
  const f = fd.get("resume");
  const fileId = f && typeof f !== "string" && f.size ? await saveUpload(f, v.id) : null;
  if (fileId && typeof fileId === "object") return { error: fileId.error };
  const r = await createApplication(j, p.data, { resumeFileId: fileId as number | null, ownerId: v.id, consent: fd.get("consent") === "on" }, me(v));
  if ("error" in r) return { error: r.error };
  return done(r.dups ? `Candidate added. Note: they are also in ${r.dups} other application${r.dups === 1 ? "" : "s"} (see Duplicates).` : "Candidate added.", r.row.id);
}

/** Import from talent pool: a new application on this job, copied from the pooled one (which stays as it is). */
export async function importFromPool(jobId: number, ids: number[]): Promise<Res> {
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
    if (a.consentAt) await (await getDb()).update(t.applications).set({ consentAt: a.consentAt }).where(eq(t.applications.id, r.row.id));
    n++;
  }
  return n ? done(`${n} candidate${n === 1 ? "" : "s"} imported from the talent pool.${last ? ` Some were skipped: ${last}` : ""}`) : { error: last ?? "Pick someone to import." };
}

/** Move to another stage. Preboarding hands the candidate to Org > Onboarding (HR only); Hired happens there. */
export async function moveStage(id: number, stage: string): Promise<Res> {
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
  const db = await getDb();
  await db.update(t.applications).set({ stage, stageAt: new Date() }).where(eq(t.applications.id, a.id));
  await logActivity(`application:${a.id}`, me(v), `Moved to ${stage}`, `From ${a.stage}`);
  return done(`Moved to ${stage}.`);
}

export async function bulkMove(ids: number[], stage: string): Promise<Res> {
  let n = 0; let last: string | undefined;
  for (const id of ids.slice(0, 100)) { const r = await moveStage(id, stage); if (r.error) last = r.error; else n++; }
  return n ? done(`${n} candidate${n === 1 ? "" : "s"} moved to ${stage}.${last ? ` Some were skipped: ${last}` : ""}`) : { error: last ?? "Nothing moved." };
}

/** Archive with a reason (never delete), optionally keeping them in the Talent Pool. */
export async function archiveApplication(id: number, reason: string, pool: boolean): Promise<Res> {
  const x = await workable(id);
  if (!x) return { error: "Candidate not found." };
  const { v, a } = x;
  if (a.stage === HIRED) return { error: "A hired candidate can't be archived." };
  if (a.stage === PREBOARDING) return { error: "This candidate is in preboarding. Archive them in Org > Onboarding." };
  if (reason.trim().length < 3) return { error: "Pick a reason." };
  const db = await getDb();
  await db.update(t.applications).set({ stage: ARCHIVED, stageAt: new Date(), archiveReason: reason.trim(), talentPool: pool ? 1 : a.talentPool }).where(eq(t.applications.id, a.id));
  await logActivity(`application:${a.id}`, me(v), "Archived", `${reason.trim()}${pool ? " · added to Talent Pool" : ""}`);
  return done("Candidate archived.");
}

export async function bulkArchive(ids: number[], reason: string): Promise<Res> {
  let n = 0;
  for (const id of ids.slice(0, 100)) if (!(await archiveApplication(id, reason, false)).error) n++;
  return n ? done(`${n} candidate${n === 1 ? "" : "s"} archived.`) : { error: "Nothing archived." };
}

export async function restoreApplication(id: number): Promise<Res> {
  const x = await workable(id);
  if (!x) return { error: "Candidate not found." };
  if (x.a.stage !== ARCHIVED) return { error: "Only archived candidates can be restored." };
  if (x.j.status !== "open") return { error: "The job is no longer open." };
  const db = await getDb();
  await db.update(t.applications).set({ stage: x.j.stages[0], stageAt: new Date(), archiveReason: null }).where(eq(t.applications.id, x.a.id));
  await logActivity(`application:${x.a.id}`, me(x.v), "Restored", `Back to ${x.j.stages[0]}`);
  return done(`Restored to ${x.j.stages[0]}.`);
}

/** Rollback (Archived candidates): back to the first stage of each one's job. */
export async function bulkRestore(ids: number[]): Promise<Res> {
  let n = 0; let last: string | undefined;
  for (const id of ids.slice(0, 100)) { const r = await restoreApplication(id); if (r.error) last = r.error; else n++; }
  return n ? done(`${n} candidate${n === 1 ? "" : "s"} rolled back.${last ? ` Some were skipped: ${last}` : ""}`) : { error: last ?? "Nothing to roll back." };
}

export async function setTalentPool(id: number, on: boolean): Promise<Res> {
  const x = await workable(id);
  if (!x) return { error: "Candidate not found." };
  const db = await getDb();
  await db.update(t.applications).set({ talentPool: on ? 1 : 0 }).where(eq(t.applications.id, x.a.id));
  await logActivity(`application:${x.a.id}`, me(x.v), on ? "Added to Talent Pool" : "Removed from Talent Pool");
  return done(on ? "Added to the Talent Pool." : "Removed from the Talent Pool.");
}

export async function setTags(id: number, tags: string[]): Promise<Res> {
  const x = await workable(id);
  if (!x) return { error: "Candidate not found." };
  const clean = [...new Set(tags.map((s) => String(s).trim()).filter(Boolean))].slice(0, 10).map((s) => s.slice(0, 30));
  const db = await getDb();
  await db.update(t.applications).set({ tags: clean }).where(eq(t.applications.id, x.a.id));
  return done("Tags saved.");
}

export async function commentApplication(id: number, text: string): Promise<Res> {
  const v = await requireViewer();
  const x = await app(id);
  if (!x) return { error: "Candidate not found." };
  const { canSeeApplication } = await import("@/lib/hire");
  if (!(await canSeeApplication(v, x.a, x.j))) return { error: "Candidate not found." };
  if (text.trim().length < 2) return { error: "Write a comment." };
  await logActivity(`application:${x.a.id}`, me(v), "Commented", text.trim().slice(0, 2000));
  return done("Comment added.");
}

/* ───────── Interviews and scorecards ───────── */

const Iv = z.object({
  applicationId: z.number().int().positive(), date: Day, time: z.string().regex(/^\d{2}:\d{2}$/, "Pick a time"),
  minutes: z.number().int().min(15).max(480), mode: z.enum(["video", "in_person", "phone"]), where: z.string().trim().max(300),
  interviewerIds: z.array(z.number().int().positive()).min(1, "Pick at least one interviewer").max(8),
});

/** Schedule from the candidate. Each interviewer gets a notification and an Inbox task to fill the scorecard. */
export async function scheduleInterview(input: unknown): Promise<Res> {
  const p = Iv.safeParse(input);
  if (!p.success) return bad(p.error);
  const x = await workable(p.data.applicationId);
  if (!x) return { error: "Candidate not found." };
  const { v, a, j } = x;
  if (!j.stages.includes(a.stage)) return { error: "Interviews are scheduled while the candidate is in the hiring flow." };
  const startsAt = new Date(`${p.data.date}T${p.data.time}:00+05:30`);
  if (startsAt.getTime() < Date.now() - 3600000) return { error: "Pick a time in the future." };
  const db = await getDb();
  const [iv] = await db.insert(t.interviews).values({ applicationId: a.id, stage: a.stage, startsAt, minutes: p.data.minutes, mode: p.data.mode, where: p.data.where || null, interviewerIds: [...new Set(p.data.interviewerIds)], createdById: v.id }).returning();
  const name = `${a.firstName} ${a.lastName}`.trim();
  const when = `${fD(p.data.date)}, ${p.data.time}`;
  await db.insert(t.inboxItems).values(iv.interviewerIds.map((id) => ({
    kind: "hire.feedback", title: `Interview feedback: ${name}`, body: `${a.stage} for ${j.title} · ${when}. Fill the scorecard after the interview.`,
    assigneeId: id, link: `/hire/candidates/${a.id}?iv=${iv.id}`, dedupeKey: `feedback:${iv.id}:${id}`,
  }))).onConflictDoNothing();
  await notify(iv.interviewerIds, { title: `Interview scheduled: ${name}`, body: `${a.stage} for ${j.title} · ${when}${p.data.where ? ` · ${p.data.where}` : ""}`, link: `/hire/candidates/${a.id}?iv=${iv.id}`, ref: `application:${a.id}` }, me(v), true);
  await logActivity(`application:${a.id}`, me(v), `Scheduled ${a.stage}`, `${when} · ${iv.interviewerIds.length} interviewer${iv.interviewerIds.length === 1 ? "" : "s"}`);
  return done("Interview scheduled. Interviewers were notified.", iv.id);
}

export async function cancelInterview(id: number): Promise<Res> {
  const v = await requireViewer();
  const db = await getDb();
  const [iv] = await db.select().from(t.interviews).where(eq(t.interviews.id, Number(id)));
  if (!iv || iv.status !== "scheduled") return { error: "This interview can't be cancelled." };
  const x = await workable(iv.applicationId);
  if (!x) return { error: "Interview not found." };
  await db.update(t.interviews).set({ status: "cancelled" }).where(eq(t.interviews.id, iv.id));
  for (const i of iv.interviewerIds) await autoClose(`feedback:${iv.id}:${i}`, v.id, "Interview cancelled");
  await notify(iv.interviewerIds, { title: `Interview cancelled: ${x.a.firstName} ${x.a.lastName}`, link: `/hire/candidates/${x.a.id}`, ref: `application:${x.a.id}` }, me(v));
  await logActivity(`application:${x.a.id}`, me(v), `Cancelled ${iv.stage} interview`);
  return done("Interview cancelled.");
}

const Score = z.object({
  interviewId: z.number().int().positive(),
  ratings: z.record(z.string(), z.number().int().min(1).max(5)),
  recommendation: z.enum(["strong_yes", "yes", "no", "strong_no"]),
  notes: z.string().trim().min(10, "Add a few lines on how it went (10+ characters)").max(4000),
});

/** An interviewer fills the scorecard. Closes their Inbox task; the interview is done once everyone has. */
export async function submitScorecard(input: unknown): Promise<Res> {
  const v = await requireViewer();
  const p = Score.safeParse(input);
  if (!p.success) return bad(p.error);
  const db = await getDb();
  const [iv] = await db.select().from(t.interviews).where(eq(t.interviews.id, p.data.interviewId));
  if (!iv || iv.status === "cancelled") return { error: "Interview not found." };
  if (!iv.interviewerIds.includes(v.id)) return { error: "Only the interviewers can fill this scorecard." };
  const x = await app(iv.applicationId);
  if (!x) return { error: "Candidate not found." };
  const crit = x.j.scorecard.length ? x.j.scorecard : (await getHireSettings()).scorecard;
  if (crit.some((c) => !p.data.ratings[c])) return { error: "Rate every criterion." };
  const ratings = Object.fromEntries(crit.map((c) => [c, p.data.ratings[c]]));
  await db.insert(t.scorecards).values({ interviewId: iv.id, applicationId: iv.applicationId, interviewerId: v.id, ratings, recommendation: p.data.recommendation, notes: p.data.notes })
    .onConflictDoUpdate({ target: [t.scorecards.interviewId, t.scorecards.interviewerId], set: { ratings, recommendation: p.data.recommendation, notes: p.data.notes, submittedAt: new Date() } });
  await autoClose(`feedback:${iv.id}:${v.id}`, v.id, "Scorecard submitted");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(t.scorecards).where(eq(t.scorecards.interviewId, iv.id));
  if (Number(n) >= iv.interviewerIds.length) await db.update(t.interviews).set({ status: "done" }).where(eq(t.interviews.id, iv.id));
  await logActivity(`application:${iv.applicationId}`, me(v), `Submitted ${iv.stage} scorecard`, p.data.recommendation.replace("_", " "));
  await notify([x.j.recruiterId, x.j.hiringManagerId], { title: `Feedback in: ${x.a.firstName} ${x.a.lastName}`, body: `${v.name} · ${iv.stage} · ${p.data.recommendation.replace("_", " ")}`, link: `/hire/candidates/${x.a.id}`, ref: `application:${x.a.id}` }, me(v));
  return done("Scorecard submitted.");
}

/* ───────── Career site and referrals ───────── */

/** Public career page application. The honeypot field stops simple bots. */
export async function careerApply(fd: FormData): Promise<Res> {
  if (String(fd.get("website") ?? "")) return { ok: "Thanks! Your application is in." };
  const j = await job(Number(fd.get("jobId")));
  if (!j || j.status !== "open" || j.visibility !== "online") return { error: "This job is no longer open." };
  if (fd.get("consent") !== "on") return { error: "Please agree to how we use your details." };
  const p = Cand.safeParse({ ...fdObj(fd, CAND_KEYS), source: "Career site", jobId: j.id });
  if (!p.success) return bad(p.error);
  const f = fd.get("resume");
  if (!f || typeof f === "string" || !f.size) return { error: "Attach your resume." };
  const fileId = await saveUpload(f, null);
  if (fileId && typeof fileId === "object") return { error: fileId.error };
  const r = await createApplication(j, p.data, { resumeFileId: fileId as number | null, consent: true }, { id: null, name: `${p.data.firstName} ${p.data.lastName}`.trim() });
  if ("error" in r) return { error: r.error?.includes("already") ? "You've already applied for this job. We'll be in touch." : "Thanks for your interest. You can apply again later." };
  await notify([j.recruiterId, j.hiringManagerId, ...(j.recruiterId ? [] : await hrIds())], { title: `New application: ${p.data.firstName} ${p.data.lastName}`, body: `${j.code} · ${j.title} · Career site`, link: `/hire/candidates/${r.row.id}`, ref: `application:${r.row.id}` });
  return { ok: "Thanks! Your application is in. We'll be in touch." };
}

/** Internal referral: an employee refers someone for an open internal job. */
export async function referCandidate(fd: FormData): Promise<Res> {
  const v = await requireViewer();
  const j = await job(Number(fd.get("jobId")));
  if (!j || j.status !== "open" || !j.internal || j.visibility === "confidential") return { error: "This job isn't open for referrals." };
  const p = Cand.safeParse({ ...fdObj(fd, CAND_KEYS), source: "Employee referral", jobId: j.id });
  if (!p.success) return bad(p.error);
  const db = await getDb();
  const [self] = await db.select({ id: t.employees.id }).from(t.employees).where(sql`lower(${t.employees.email}) = ${p.data.email} or lower(${t.employees.personalEmail}) = ${p.data.email}`);
  if (self) return { error: "This person already works here." };
  const f = fd.get("resume");
  const fileId = f && typeof f !== "string" && f.size ? await saveUpload(f, v.id) : null;
  if (fileId && typeof fileId === "object") return { error: fileId.error };
  const r = await createApplication(j, p.data, { resumeFileId: fileId as number | null, referredById: v.id }, me(v));
  if ("error" in r) return { error: r.error };
  await logActivity(`application:${r.row.id}`, me(v), "Referred", String(fd.get("why") ?? "").trim().slice(0, 1000) || null);
  await notify([j.recruiterId, ...(j.recruiterId ? [] : await hrIds())], { title: `New referral from ${v.name}`, body: `${p.data.firstName} ${p.data.lastName} for ${j.title}`, link: `/hire/candidates/${r.row.id}`, ref: `application:${r.row.id}` }, me(v));
  return done("Thanks for the referral! HR will review it.", r.row.id);
}

/* ───────── Settings ───────── */

export async function saveHireSettings(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = hireSettings.safeParse(input);
  if (!p.success) return bad(p.error);
  const clash = p.data.stages.find((s) => [PREBOARDING, HIRED, ARCHIVED].includes(s));
  if (clash) return { error: `“${clash}” is a fixed stage; leave it out of the flow.` };
  const db = await getDb();
  await db.insert(t.settings).values({ key: "hire", value: p.data }).onConflictDoUpdate({ target: t.settings.key, set: { value: p.data } });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "settings", 0, "Updated Hire settings");
  return done("Hire settings saved.");
}
