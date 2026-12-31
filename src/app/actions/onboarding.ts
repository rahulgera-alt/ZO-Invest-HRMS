"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson, backendUpload } from "@/lib/backend";
import { deptMap, getCoreState, getLifecycleState, locMap } from "@/lib/api-store";
import type * as T from "@/lib/types";
import { requirePeopleAdmin, requireViewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { autoClose } from "@/lib/inbox";
import { saveUpload } from "@/lib/files";
import { getOnboardingSettings, nextCode, startOnboarding } from "@/lib/onboarding";
import { onboardingSettings } from "@/lib/onboarding-rules";
import { hrIds, logActivity, notify } from "@/lib/notify";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { archiveFromCandidate, markHiredFromCandidate } from "@/lib/hire";

type Res = { ok?: string; error?: string; id?: string };
const done = (ok: string, id?: string): Res => { revalidatePath("/", "layout"); return { ok, id }; };
const bad = (e: z.ZodError): Res => ({ error: e.issues[0]?.message ?? "Check the form." });
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optId = z.string().min(1).nullable();

async function candidate(id: string) {
  const { candidates } = await getLifecycleState();
  return candidates.find((c) => c.id === id) ?? null;
}

/* ───────── Preboarding (HR) ───────── */

const Cand = z.object({
  id: z.string().min(1).nullable(),
  firstName: z.string().trim().min(1, "Enter the first name").max(80), lastName: z.string().trim().max(80),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email")),
  phone: z.string().trim().max(20).refine((s) => !s || /^[+\d][\d\s-]{6,}$/.test(s), "Enter a valid phone number"),
  gender: z.string().trim().max(20), designation: z.string().trim().max(120),
  departmentId: optId, locationId: optId, managerId: optId,
  employmentType: z.enum(["full_time", "intern", "contract", "consultant"]),
  joiningDate: Day.or(z.literal("")),
});

export async function saveCandidate(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Cand.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, ...a } = p.data;
  const { employees, departments, locations } = await getCoreState();
  const clash = employees.some((e) => e.email?.toLowerCase() === a.email || e.personalEmail?.toLowerCase() === a.email);
  if (clash) return { error: "An employee already uses this email." };
  const row = {
    firstName: a.firstName, lastName: a.lastName, email: a.email,
    phone: a.phone || undefined, gender: a.gender || undefined, designation: a.designation || undefined,
    department: a.departmentId ? deptMap(departments).get(a.departmentId)?.name : undefined,
    location: a.locationId ? locMap(locations).get(a.locationId)?.name : undefined,
    managerId: a.managerId ?? undefined, employmentType: a.employmentType, joiningDate: a.joiningDate || undefined,
  };
  if (id) {
    const c = await candidate(id);
    if (!c || c.stage === "hired") return { error: "This candidate can't be edited." };
    await backendJson("PATCH", `/api/hrms/onboarding/candidates/${encodeURIComponent(id)}`, row);
    await logActivity(`candidate:${id}`, { id: v.id, name: v.name }, "Updated details");
    return done("Candidate saved.", id);
  }
  const c = await backendJson<{ externalId: string }>("POST", "/api/hrms/onboarding/candidates", row);
  await logActivity(`candidate:${c.externalId}`, { id: v.id, name: v.name }, "Added the candidate", "Preboarding started");
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "candidate", c.externalId, `Added candidate ${a.firstName} ${a.lastName}`.trim());
  return done("Candidate added. Preboarding has started.", c.externalId);
}

const Offer = z.object({ candidateId: z.string().min(1), ctc: z.string().trim().min(2, "Enter the CTC").max(60), joiningDate: Day, letter: z.string().trim().min(20, "Write the offer letter").max(8000) });

export async function releaseOffer(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Offer.safeParse(input);
  if (!p.success) return bad(p.error);
  const c = await candidate(p.data.candidateId);
  if (!c || ["hired", "archived"].includes(c.stage)) return { error: "This candidate is closed." };
  if (p.data.joiningDate < todayIST()) return { error: "The joining date can't be in the past." };
  const revised = !!c.offer;
  await backendJson("PATCH", `/api/hrms/onboarding/candidates/${encodeURIComponent(c.id)}`, {
    offer: { ctc: p.data.ctc, joiningDate: p.data.joiningDate, letter: p.data.letter },
    joiningDate: p.data.joiningDate,
    stage: "offer_released",
    offerReleasedAt: new Date().toISOString(),
    respondedAt: null,
    responseNote: null,
  });
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, revised ? "Revised the offer" : "Released the offer", `CTC ${p.data.ctc} · joining ${fD(p.data.joiningDate)}`);
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "candidate", c.id, `${revised ? "Revised" : "Released"} offer for ${c.firstName} ${c.lastName}`.trim());
  return done(`Offer ${revised ? "revised" : "released"}. Share the candidate's portal link with them.`);
}

export async function setOfferResponse(candidateId: string, accepted: boolean, note: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const c = await candidate(candidateId);
  if (!c || !c.offer || ["hired", "archived"].includes(c.stage)) return { error: "There is no open offer." };
  return respond(c, accepted, note, { id: v.id, name: v.name });
}

async function respond(c: T.Candidate, accepted: boolean, note: string, actor: { id: string | null; name: string }): Promise<Res> {
  await backendJson("PATCH", `/api/hrms/onboarding/candidates/${encodeURIComponent(c.id)}`, {
    stage: accepted ? "offer_accepted" : "offer_declined", respondedAt: new Date().toISOString(), responseNote: note.trim().slice(0, 1000) || null,
  });
  const name = `${c.firstName} ${c.lastName}`.trim();
  await logActivity(`candidate:${c.id}`, actor.id ? { id: actor.id, name: actor.name } : null, accepted ? `Offer accepted${actor.id ? " (recorded by HR)" : ""}` : `Offer declined${actor.id ? " (recorded by HR)" : ""}`, note.trim() || null);
  await notify([c.ownerId, c.managerId, ...(await hrIds())], { title: `${name} ${accepted ? "accepted" : "declined"} the offer`, body: accepted ? `Joining ${c.offer?.joiningDate ? fD(c.offer.joiningDate) : "date to be confirmed"}.` : note.trim() || null, link: `/org/onboarding/candidates/${c.id}`, ref: `candidate:${c.id}` }, actor.id ? { id: actor.id, name: actor.name } : undefined);
  if (!accepted) await archiveFromCandidate(c, "Offer declined", actor.id ? { id: actor.id, name: actor.name } : { id: null, name });
  return done(accepted ? "Offer marked as accepted." : "Offer marked as declined.");
}

export async function verifyDoc(candidateId: string, index: number, status: "verified" | "rejected", note: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const c = await candidate(candidateId);
  const d = c?.docs[index];
  if (!c || !d) return { error: "Document not found." };
  if (!d.fileId) return { error: "Nothing has been uploaded yet." };
  if (status === "rejected" && note.trim().length < 3) return { error: "Say what is wrong so the candidate can upload it again." };
  await backendJson("PATCH", `/api/hrms/onboarding/candidates/${encodeURIComponent(c.id)}/docs/${index}`, { status, note: note.trim() || undefined });
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, `${status === "verified" ? "Verified" : "Rejected"} ${d.name}`, note.trim() || null);
  return done(status === "verified" ? "Document verified." : "Document rejected. The candidate can upload it again.");
}

export async function archiveCandidate(candidateId: string, reason: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const c = await candidate(candidateId);
  if (!c || c.stage === "hired") return { error: "This candidate can't be archived." };
  if (reason.trim().length < 3) return { error: "Add a reason." };
  await backendJson("PATCH", `/api/hrms/onboarding/candidates/${encodeURIComponent(c.id)}`, { stage: "archived", archiveReason: reason.trim() });
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, "Archived", reason.trim());
  await archiveFromCandidate(c, reason.trim(), { id: v.id, name: v.name });
  return done("Candidate archived.");
}

const Bgv = z.object({ candidateId: z.string().min(1), status: z.enum(["not_started", "in_progress", "clear", "discrepancy"]), agency: z.string().trim().max(80), note: z.string().trim().max(1000) });

export async function saveBgv(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Bgv.safeParse(input);
  if (!p.success) return bad(p.error);
  if (p.data.status === "discrepancy" && p.data.note.length < 3) return { error: "Say what the discrepancy is." };
  const c = await candidate(p.data.candidateId);
  if (!c) return { error: "Candidate not found." };
  await backendJson("PUT", `/api/hrms/onboarding/candidates/${encodeURIComponent(c.id)}/bgv`, {
    status: p.data.status, agency: p.data.agency || undefined, note: p.data.note || undefined,
  });
  const label = { not_started: "Not started", in_progress: "In progress", clear: "Clear", discrepancy: "Discrepancy found" }[p.data.status];
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, `Background verification: ${label}`, p.data.note || null);
  return done("Background verification updated.");
}

export async function newPortalLink(candidateId: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  await backendJson("POST", `/api/hrms/onboarding/candidates/${encodeURIComponent(candidateId)}/portal-link`);
  await logActivity(`candidate:${candidateId}`, { id: v.id, name: v.name }, "Made a new portal link", "The old link no longer works.");
  return done("New link made. The old one no longer works.");
}

export async function hireCandidate(candidateId: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const c = await candidate(candidateId);
  if (!c || c.stage === "hired" || c.stage === "archived") return { error: "This candidate is closed." };
  if (c.stage !== "offer_accepted") return { error: "The offer has to be accepted first." };
  const doj = c.offer?.joiningDate ?? c.joiningDate;
  if (!doj) return { error: "Set the joining date first." };
  const [{ departments, locations }, s] = await Promise.all([getCoreState(), getOnboardingSettings()]);
  const code = await nextCode();
  const name = `${c.firstName} ${c.lastName}`.trim();
  const e = await backendJson<{ kekaEmployeeId: string }>("POST", "/api/hrms/employees", {
    employeeNumber: code, firstName: c.firstName, lastName: c.lastName, displayName: name,
    personalEmail: c.email, mobilePhone: c.phone ?? undefined, gender: c.gender ?? undefined, designation: c.designation ?? undefined,
    department: c.departmentId ? deptMap(departments).get(c.departmentId)?.name : undefined,
    location: c.locationId ? locMap(locations).get(c.locationId)?.name : undefined,
    managerId: c.managerId, employmentType: c.employmentType, joiningDate: doj,
    hrmsStatus: doj <= todayIST() ? s.afterJoining : "onboarding", meta: { source: "onboarding", candidateId: c.id },
  });
  await backendJson("PATCH", `/api/hrms/onboarding/candidates/${encodeURIComponent(c.id)}`, { stage: "hired", employeeId: e.kekaEmployeeId });
  await backendJson("POST", "/api/hrms/inbox", {
    kind: "people.missing_email", title: `Add sign-in email for ${name}`, body: "They can't sign in until their work email is on their profile and HR sets a password.",
    assigneeRole: "admin", subjectId: e.kekaEmployeeId, link: `/people/${e.kekaEmployeeId}?edit=1`, dedupeKey: `missing_email:${e.kekaEmployeeId}`,
  });
  await logActivity(`candidate:${c.id}`, { id: v.id, name: v.name }, "Added as employee", `${code} · joining ${fD(doj)}`);
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "employee", e.kekaEmployeeId, `Added ${name} (${code}) from preboarding`);
  await markHiredFromCandidate(c, { id: v.id, name: v.name });
  const n = await startOnboarding(e.kekaEmployeeId, { id: v.id, name: v.name }, c.docs);
  return done(`${name} is now ${code}. ${n} onboarding task${n === 1 ? "" : "s"} assigned.`, e.kekaEmployeeId);
}

/* ───────── Candidate portal (no sign-in; public backend routes) ───────── */

export async function portalRespond(token: string, accepted: boolean, note: string): Promise<Res> {
  if (!accepted && note.trim().length < 3) return { error: "Please tell us why, so we can learn from it." };
  try {
    await backendJson("POST", `/api/hrms/public/join/${encodeURIComponent(token)}/respond`, {
      decision: accepted ? "accept" : "decline",
      note: note.trim(),
    }, { skipAuth: true });
    revalidatePath(`/join/${token}`);
    return { ok: accepted ? "Thank you! You have accepted the offer." : "Thank you for letting us know." };
  } catch (e) {
    return { error: (e as Error).message || "This offer is no longer open. Please contact HR." };
  }
}

export async function portalUpload(fd: FormData): Promise<Res> {
  const token = String(fd.get("token") ?? "");
  const index = Number(fd.get("index"));
  const file = fd.get("file");
  if (!token || token.length < 20) return { error: "This link no longer works. Please contact HR." };
  if (!file || typeof file === "string" || !file.size) return { error: "Choose a file." };
  try {
    await backendUpload(`/api/hrms/public/join/${encodeURIComponent(token)}/docs/${index}`, file, undefined, file.name, { skipAuth: true });
    revalidatePath(`/join/${token}`);
    return { ok: "Document uploaded." };
  } catch (e) {
    return { error: (e as Error).message || "Could not upload document." };
  }
}

/* ───────── Onboarding tasks ───────── */

export async function updateOnboardingTask(fd: FormData): Promise<Res> {
  const v = await requireViewer();
  const id = String(fd.get("id") ?? "").trim();
  const status = z.enum(["not_started", "in_progress", "done"]).safeParse(fd.get("status"));
  if (!status.success) return { error: "Pick a status." };
  const { onboardingTasks } = await getLifecycleState();
  const task = onboardingTasks.find((tk) => tk.id === id);
  if (!task) return { error: "Task not found." };
  if (!(v.isPeopleAdmin || task.assigneeId === v.id)) return { error: "This task is assigned to someone else." };
  let fileId = task.fileId;
  const up = await saveUpload(fd.get("file"), v.id);
  if (up && typeof up === "object") return up;
  if (typeof up === "string") fileId = up;
  if (status.data === "done" && task.kind === "document" && !fileId) return { error: "Upload the document to finish this task." };
  const isDone = status.data === "done";
  const note = String(fd.get("note") ?? "").trim().slice(0, 1000);
  await backendJson("PATCH", `/api/hrms/onboarding/tasks/${encodeURIComponent(task.id)}`, { status: status.data, fileId: fileId ?? undefined, note: note || task.note || undefined });
  if (isDone) await autoClose(`onbtask:${task.id}`, v.id, note || "Done");
  else await backendJson("POST", "/api/hrms/inbox/reopen-key", { dedupeKey: `onbtask:${task.id}` });
  await logActivity(`onboarding:${task.employeeId}`, { id: v.id, name: v.name }, `Task “${task.title}”: ${status.data.replace("_", " ")}`, note || null);
  return done(isDone ? "Task done." : "Task updated.");
}

const Tpl = z.object({
  id: z.string().min(1).nullable(), title: z.string().trim().min(3, "Name the task").max(120), description: z.string().trim().max(500),
  owner: z.enum(["employee", "manager", "hr"]), stage: z.enum(["before_joining", "joining_day", "after_joining"]), days: z.number().int().min(0).max(120),
  kind: z.enum(["general", "document"]), active: z.boolean(),
});

export async function saveOnboardingTemplate(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Tpl.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, ...a } = p.data;
  if (id) {
    await backendJson("PUT", `/api/hrms/onboarding/templates/${encodeURIComponent(id)}`, {
      ...a, description: a.description || null, days: a.stage === "joining_day" ? 0 : a.days, active: a.active, sort: 99,
    });
  } else {
    await backendJson("POST", "/api/hrms/onboarding/templates", {
      ...a, description: a.description || undefined, days: a.stage === "joining_day" ? 0 : a.days, active: a.active, sort: 99,
    });
  }
  await audit({ actorId: v.id, actorLabel: v.name }, id ? "UPDATE" : "CREATE", "onboarding_task_template", id, `${id ? "Updated" : "Added"} onboarding task “${a.title}”`);
  return done("Task template saved.");
}

export async function deleteOnboardingTemplate(id: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  try {
    await backendJson("DELETE", `/api/hrms/onboarding/templates/${encodeURIComponent(id)}`);
    await audit({ actorId: v.id, actorLabel: v.name }, "DELETE", "onboarding_task_template", id, `Deleted onboarding task ${id}`);
    return done("Template deleted. Tasks already assigned stay.");
  } catch {
    return { error: "Template not found." };
  }
}

export async function saveOnboardingSettings(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = onboardingSettings.safeParse(input);
  if (!p.success) return bad(p.error);
  await backendJson("PUT", "/api/hrms/settings/onboarding", { value: p.data });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "settings", "onboarding", "Updated onboarding settings");
  return done("Onboarding settings saved.");
}
