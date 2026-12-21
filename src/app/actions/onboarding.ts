"use server";
import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requirePeopleAdmin, requireViewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { autoClose } from "@/lib/inbox";
import { saveUpload } from "@/lib/files";
import { getOnboardingSettings, newToken, nextCode, startOnboarding } from "@/lib/onboarding";
import { onboardingSettings } from "@/lib/onboarding-rules";
import { hrIds, logActivity, notify } from "@/lib/notify";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { archiveFromCandidate, markHiredFromCandidate } from "@/lib/hire";

type Res = { ok?: string; error?: string; id?: number };
const done = (ok: string, id?: number): Res => { revalidatePath("/", "layout"); return { ok, id }; };
const bad = (e: z.ZodError): Res => ({ error: e.issues[0]?.message ?? "Check the form." });
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optId = z.number().int().positive().nullable();

async function candidate(id: number) {
  const db = await getDb();
  const [c] = await db.select().from(t.candidates).where(eq(t.candidates.id, Number(id)));
  return c ?? null;
}

/* ───────── Preboarding (HR) ───────── */

const Cand = z.object({
  id: z.number().int().positive().nullable(),
  firstName: z.string().trim().min(1, "Enter the first name").max(80), lastName: z.string().trim().max(80),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email")),
  phone: z.string().trim().max(20).refine((s) => !s || /^[+\d][\d\s-]{6,}$/.test(s), "Enter a valid phone number"),
  gender: z.string().trim().max(20), designation: z.string().trim().max(120),
  departmentId: optId, locationId: optId, managerId: optId,
  employmentType: z.enum(["full_time", "intern", "contract", "consultant"]),
  joiningDate: Day.or(z.literal("")),
});

/** Add a candidate (Keka "Add candidate"): the minimum record needed to start preboarding. */
export async function saveCandidate(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Cand.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, ...a } = p.data;
  const db = await getDb();
  const [clash] = await db.select({ id: t.employees.id }).from(t.employees).where(sql`lower(${t.employees.email}) = ${a.email} or lower(${t.employees.personalEmail}) = ${a.email}`);
  if (clash) return { error: "An employee already uses this email." };
  const row = { ...a, phone: a.phone || null, gender: a.gender || null, designation: a.designation || null, joiningDate: a.joiningDate || null };
  if (id) {
    const c = await candidate(id);
    if (!c || c.stage === "hired") return { error: "This candidate can't be edited." };
    await db.update(t.candidates).set(row).where(eq(t.candidates.id, id));
    await logActivity(`candidate:${id}`, { id: v.id, name: v.name }, "Updated details");
    return done("Candidate saved.", id);
  }
  const s = await getOnboardingSettings();
  const [c] = await db.insert(t.candidates).values({ ...row, token: newToken(), ownerId: v.id, docs: s.documents.map((d) => ({ ...d, status: "pending" as const })) }).returning();
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, "Added the candidate", "Preboarding started");
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "candidate", c.id, `Added candidate ${a.firstName} ${a.lastName}`.trim());
  return done("Candidate added. Preboarding has started.", c.id);
}

const Offer = z.object({ candidateId: z.number().int().positive(), ctc: z.string().trim().min(2, "Enter the CTC").max(60), joiningDate: Day, letter: z.string().trim().min(20, "Write the offer letter").max(8000) });

/** Release (or revise) the offer. The candidate sees it on their portal link. */
export async function releaseOffer(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Offer.safeParse(input);
  if (!p.success) return bad(p.error);
  const c = await candidate(p.data.candidateId);
  if (!c || ["hired", "archived"].includes(c.stage)) return { error: "This candidate is closed." };
  if (p.data.joiningDate < todayIST()) return { error: "The joining date can't be in the past." };
  const revised = !!c.offer;
  const db = await getDb();
  await db.update(t.candidates).set({ offer: { ctc: p.data.ctc, joiningDate: p.data.joiningDate, letter: p.data.letter }, joiningDate: p.data.joiningDate, stage: "offer_released", offerReleasedAt: new Date(), respondedAt: null, responseNote: null })
    .where(eq(t.candidates.id, c.id));
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, revised ? "Revised the offer" : "Released the offer", `CTC ${p.data.ctc} · joining ${fD(p.data.joiningDate)}`);
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "candidate", c.id, `${revised ? "Revised" : "Released"} offer for ${c.firstName} ${c.lastName}`.trim());
  return done(`Offer ${revised ? "revised" : "released"}. Share the candidate's portal link with them.`);
}

/** HR records the answer by hand (e.g. the candidate replied by email). */
export async function setOfferResponse(candidateId: number, accepted: boolean, note: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const c = await candidate(candidateId);
  if (!c || !c.offer || ["hired", "archived"].includes(c.stage)) return { error: "There is no open offer." };
  return respond(c, accepted, note, { id: v.id, name: v.name });
}

async function respond(c: t.Candidate, accepted: boolean, note: string, actor: { id: number | null; name: string }): Promise<Res> {
  const db = await getDb();
  await db.update(t.candidates).set({ stage: accepted ? "offer_accepted" : "offer_declined", respondedAt: new Date(), responseNote: note.trim().slice(0, 1000) || null }).where(eq(t.candidates.id, c.id));
  const name = `${c.firstName} ${c.lastName}`.trim();
  await logActivity(`candidate:${c.id}`, actor.id ? { id: actor.id, name: actor.name } : null, accepted ? `Offer accepted${actor.id ? " (recorded by HR)" : ""}` : `Offer declined${actor.id ? " (recorded by HR)" : ""}`, note.trim() || null);
  await notify([c.ownerId, c.managerId, ...(await hrIds())], { title: `${name} ${accepted ? "accepted" : "declined"} the offer`, body: accepted ? `Joining ${c.offer?.joiningDate ? fD(c.offer.joiningDate) : "date to be confirmed"}.` : note.trim() || null, link: `/org/onboarding/candidates/${c.id}`, ref: `candidate:${c.id}` }, actor.id ? { id: actor.id, name: actor.name } : undefined);
  if (!accepted) await archiveFromCandidate(c, "Offer declined", actor.id ? { id: actor.id, name: actor.name } : { id: null, name });
  return done(accepted ? "Offer marked as accepted." : "Offer marked as declined.");
}

export async function verifyDoc(candidateId: number, index: number, status: "verified" | "rejected", note: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const c = await candidate(candidateId);
  const d = c?.docs[index];
  if (!c || !d) return { error: "Document not found." };
  if (!d.fileId) return { error: "Nothing has been uploaded yet." };
  if (status === "rejected" && note.trim().length < 3) return { error: "Say what is wrong so the candidate can upload it again." };
  c.docs[index] = { ...d, status, note: note.trim() || undefined };
  const db = await getDb();
  await db.update(t.candidates).set({ docs: c.docs }).where(eq(t.candidates.id, c.id));
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, `${status === "verified" ? "Verified" : "Rejected"} ${d.name}`, note.trim() || null);
  return done(status === "verified" ? "Document verified." : "Document rejected. The candidate can upload it again.");
}

export async function archiveCandidate(candidateId: number, reason: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const c = await candidate(candidateId);
  if (!c || c.stage === "hired") return { error: "This candidate can't be archived." };
  if (reason.trim().length < 3) return { error: "Add a reason." };
  const db = await getDb();
  await db.update(t.candidates).set({ stage: "archived", archiveReason: reason.trim() }).where(eq(t.candidates.id, c.id));
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, "Archived", reason.trim());
  await archiveFromCandidate(c, reason.trim(), { id: v.id, name: v.name });
  return done("Candidate archived.");
}

const Bgv = z.object({ candidateId: z.number().int().positive(), status: z.enum(["not_started", "in_progress", "clear", "discrepancy"]), agency: z.string().trim().max(80), note: z.string().trim().max(1000) });

/** Background verification (Org > Onboarding > Background Verification): status, agency and notes per candidate. */
export async function saveBgv(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Bgv.safeParse(input);
  if (!p.success) return bad(p.error);
  if (p.data.status === "discrepancy" && p.data.note.length < 3) return { error: "Say what the discrepancy is." };
  const c = await candidate(p.data.candidateId);
  if (!c) return { error: "Candidate not found." };
  const db = await getDb();
  await db.update(t.candidates).set({ bgv: { status: p.data.status, agency: p.data.agency || undefined, note: p.data.note || undefined, updatedAt: new Date().toISOString(), by: v.name } }).where(eq(t.candidates.id, c.id));
  const label = { not_started: "Not started", in_progress: "In progress", clear: "Clear", discrepancy: "Discrepancy found" }[p.data.status];
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, `Background verification: ${label}`, p.data.note || null);
  return done("Background verification updated.");
}

export async function newPortalLink(candidateId: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  await db.update(t.candidates).set({ token: newToken() }).where(eq(t.candidates.id, Number(candidateId)));
  await logActivity(`candidate:${candidateId}`, { id: v.id, name: v.name }, "Made a new portal link", "The old link no longer works.");
  return done("New link made. The old one no longer works.");
}

/** Add as employee: the candidate becomes an employee and their onboarding tasks start. */
export async function hireCandidate(candidateId: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const c = await candidate(candidateId);
  if (!c || c.stage === "hired" || c.stage === "archived") return { error: "This candidate is closed." };
  if (c.stage !== "offer_accepted") return { error: "The offer has to be accepted first." };
  const doj = c.offer?.joiningDate ?? c.joiningDate;
  if (!doj) return { error: "Set the joining date first." };
  const db = await getDb();
  const s = await getOnboardingSettings();
  const code = await nextCode();
  const name = `${c.firstName} ${c.lastName}`.trim();
  const [e] = await db.insert(t.employees).values({
    code, firstName: c.firstName, lastName: c.lastName, displayName: name, personalEmail: c.email, phone: c.phone, gender: c.gender, designation: c.designation,
    departmentId: c.departmentId, locationId: c.locationId, managerId: c.managerId, employmentType: c.employmentType, dateOfJoining: doj,
    status: doj <= todayIST() ? s.afterJoining : "onboarding", meta: { source: "onboarding", candidateId: c.id },
  }).returning();
  await db.update(t.candidates).set({ stage: "hired", employeeId: e.id }).where(eq(t.candidates.id, c.id));
  await db.insert(t.inboxItems).values({
    kind: "people.missing_email", title: `Add sign-in email for ${name}`, body: "They can't sign in until their work email is on their profile and HR sets a password.",
    assigneeRole: "admin", subjectId: e.id, link: `/people/${e.id}?edit=1`, dedupeKey: `missing_email:${e.id}`,
  }).onConflictDoNothing();
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, "Added as employee", `${code} · joining ${fD(doj)}`);
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "employee", e.id, `Added ${name} (${code}) from preboarding`);
  await markHiredFromCandidate(c, { id: v.id, name: v.name });
  const n = await startOnboarding(e.id, { id: v.id, name: v.name }, c.docs);
  return done(`${name} is now ${code}. ${n} onboarding task${n === 1 ? "" : "s"} assigned.`, e.id);
}

/* ───────── Candidate portal (no sign-in; the link's token is the key) ───────── */

async function byToken(token: string) {
  if (typeof token !== "string" || token.length < 20) return null;
  const db = await getDb();
  const [c] = await db.select().from(t.candidates).where(eq(t.candidates.token, token));
  return c && !["hired", "archived"].includes(c.stage) ? c : null;
}

export async function portalRespond(token: string, accepted: boolean, note: string): Promise<Res> {
  const c = await byToken(token);
  if (!c || c.stage !== "offer_released") return { error: "This offer is no longer open. Please contact HR." };
  if (!accepted && note.trim().length < 3) return { error: "Please tell us why, so we can learn from it." };
  const r = await respond(c, accepted, note, { id: null, name: `${c.firstName} ${c.lastName}`.trim() });
  return r.error ? r : { ok: accepted ? "Thank you! You have accepted the offer." : "Thank you for letting us know." };
}

export async function portalUpload(fd: FormData): Promise<Res> {
  const c = await byToken(String(fd.get("token") ?? ""));
  if (!c) return { error: "This link no longer works. Please contact HR." };
  const i = Number(fd.get("index"));
  const d = c.docs[i];
  if (!d) return { error: "Document not found." };
  if (d.status === "verified") return { error: "HR has already verified this document." };
  const id = await saveUpload(fd.get("file"), c.ownerId);
  if (id === null) return { error: "Choose a file." };
  if (typeof id === "object") return id;
  const file = fd.get("file") as File;
  c.docs[i] = { ...d, fileId: id, fileName: file.name.slice(0, 200), uploadedAt: new Date().toISOString(), status: "uploaded", note: undefined };
  const db = await getDb();
  await db.update(t.candidates).set({ docs: c.docs }).where(eq(t.candidates.id, c.id));
  await logActivity(`candidate:${c.id}`, null, `Candidate uploaded ${d.name}`, file.name);
  if (c.docs.filter((x) => x.required).every((x) => x.fileId)) {
    await notify([c.ownerId, ...(await hrIds())], { title: `${c.firstName} ${c.lastName} uploaded all required documents`, body: "Verify them on the candidate's page.", link: `/org/onboarding/candidates/${c.id}`, ref: `candidate:${c.id}` });
  }
  return { ok: `${d.name} uploaded.` };
}

/* ───────── Onboarding tasks ───────── */

/** Mark an onboarding task; a document task needs its file. Assignee or HR. */
export async function updateOnboardingTask(fd: FormData): Promise<Res> {
  const v = await requireViewer();
  const id = Number(fd.get("id"));
  const status = z.enum(["not_started", "in_progress", "done"]).safeParse(fd.get("status"));
  if (!status.success) return { error: "Pick a status." };
  const db = await getDb();
  const [task] = await db.select().from(t.onboardingTasks).where(eq(t.onboardingTasks.id, id));
  if (!task) return { error: "Task not found." };
  if (!(v.isPeopleAdmin || task.assigneeId === v.id)) return { error: "This task is assigned to someone else." };
  let fileId = task.fileId;
  const up = await saveUpload(fd.get("file"), v.id);
  if (up && typeof up === "object") return up;
  if (typeof up === "number") fileId = up;
  if (status.data === "done" && task.kind === "document" && !fileId) return { error: "Upload the document to finish this task." };
  const isDone = status.data === "done";
  const note = String(fd.get("note") ?? "").trim().slice(0, 1000);
  await db.update(t.onboardingTasks).set({ status: status.data, fileId, note: note || task.note, completedById: isDone ? v.id : null, completedAt: isDone ? new Date() : null }).where(eq(t.onboardingTasks.id, task.id));
  if (isDone) await autoClose(`onbtask:${task.id}`, v.id, note || "Done");
  else await db.update(t.inboxItems).set({ status: "pending", closedAt: null, closedById: null, closeNote: null }).where(and(eq(t.inboxItems.dedupeKey, `onbtask:${task.id}`)));
  await logActivity(`onboarding:${task.employeeId}`, { id: v.id, name: v.name }, `Task “${task.title}”: ${status.data.replace("_", " ")}`, note || null);
  return done(isDone ? "Task done." : "Task updated.");
}

const Tpl = z.object({
  id: z.number().int().positive().nullable(), title: z.string().trim().min(3, "Name the task").max(120), description: z.string().trim().max(500),
  owner: z.enum(["employee", "manager", "hr"]), stage: z.enum(["before_joining", "joining_day", "after_joining"]), days: z.number().int().min(0).max(120),
  kind: z.enum(["general", "document"]), active: z.boolean(),
});

export async function saveOnboardingTemplate(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Tpl.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, ...a } = p.data;
  const row = { ...a, description: a.description || null, days: a.stage === "joining_day" ? 0 : a.days, active: a.active ? 1 : 0 };
  const db = await getDb();
  if (id) await db.update(t.onboardingTaskTemplates).set(row).where(eq(t.onboardingTaskTemplates.id, id));
  else await db.insert(t.onboardingTaskTemplates).values({ ...row, sort: 99 });
  await audit({ actorId: v.id, actorLabel: v.name }, id ? "UPDATE" : "CREATE", "onboarding_task_template", id, `${id ? "Updated" : "Added"} onboarding task “${a.title}”`);
  return done("Task template saved.");
}

export async function deleteOnboardingTemplate(id: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [row] = await db.delete(t.onboardingTaskTemplates).where(eq(t.onboardingTaskTemplates.id, Number(id))).returning();
  if (!row) return { error: "Template not found." };
  await audit({ actorId: v.id, actorLabel: v.name }, "DELETE", "onboarding_task_template", id, `Deleted onboarding task “${row.title}”`);
  return done("Template deleted. Tasks already assigned stay.");
}

export async function saveOnboardingSettings(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = onboardingSettings.safeParse(input);
  if (!p.success) return bad(p.error);
  const db = await getDb();
  await db.insert(t.settings).values({ key: "onboarding", value: p.data }).onConflictDoUpdate({ target: t.settings.key, set: { value: p.data, updatedAt: new Date() } });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "settings", "onboarding", "Updated onboarding settings");
  return done("Onboarding settings saved.");
}
