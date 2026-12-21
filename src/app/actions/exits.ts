"use server";
import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requirePeopleAdmin, requireViewer, type Viewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { autoClose } from "@/lib/inbox";
import { exitSettings, SURVEY, type ExitSettings } from "@/lib/exit-rules";
import { closeExitInbox, getExitSettings, lastWorkingDay, openExitFor } from "@/lib/exits";
import { hrIds, logActivity, notify } from "@/lib/notify";
import { addDays, todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { isPreviewing } from "@/lib/target";

type Res = { ok?: string; error?: string; id?: number };
const done = (ok: string, id?: number): Res => { revalidatePath("/", "layout"); return { ok, id }; };
const bad = (e: z.ZodError): Res => ({ error: e.issues[0]?.message ?? "Check the form." });
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const me = (v: Viewer) => ({ id: v.id, name: v.name });
const A = (v: Viewer) => ({ actorId: v.id, actorLabel: v.name });

async function person(id: number) {
  const db = await getDb();
  const [e] = await db.select().from(t.employees).where(eq(t.employees.id, id));
  return e ?? null;
}
const profileExit = (id: number) => `/people/${id}?tab=exit`;

/** Inbox review items for the reviewers still to act, in order: only the first waiting level is open. */
async function openNextReview(x: t.Exit, name: string) {
  const db = await getDb();
  const next = x.reviewers.find((r) => r.status === "pending" || r.status === "waiting");
  if (!next) return null;
  next.status = "pending";
  await db.update(t.exits).set({ reviewers: x.reviewers }).where(eq(t.exits.id, x.id));
  await db.insert(t.inboxItems).values({
    kind: "exit.review", title: `${name}: ${x.type === "resignation" ? "Resignation" : "Termination"} review`,
    body: `${x.reason}${x.comment ? ` · “${x.comment}”` : ""}`, assigneeId: next.assigneeId, assigneeRole: next.assigneeId ? null : "hr",
    subjectId: x.employeeId, link: `/org/exits/${x.id}`, dedupeKey: `exitreview:${x.id}:${next.level}`,
  }).onConflictDoNothing();
  const to = next.assigneeId ? [next.assigneeId] : await hrIds();
  await notify(to, { title: `${name}'s ${x.type} is waiting for your review`, body: `Notice date ${fD(x.noticeDate)}, last working day ${fD(x.lastWorkingDay)}.`, link: "/inbox", ref: `exit:${x.id}` });
  return next;
}

/** Reviewers from the settings: the manager (when there is one), then HR. */
function reviewersFor(s: ExitSettings, e: t.Employee, type: "resignation" | "termination", byHr: boolean): t.ExitReviewer[] {
  if (type === "termination") return byHr || !s.terminationApproval ? [] : [{ level: 1, who: "hr", assigneeId: null, status: "waiting" }];
  const out: t.ExitReviewer[] = [];
  for (const who of s.approvers) {
    if (who === "manager" && (!e.managerId || e.managerId === e.id)) continue;
    out.push({ level: out.length + 1, who, assigneeId: who === "manager" ? e.managerId : null, status: "waiting" });
  }
  return out.length ? out : [{ level: 1, who: "hr", assigneeId: null, status: "waiting" }];
}

/* ───────── Request ───────── */

const Resign = z.object({ reason: z.string().trim().min(2, "Pick a reason").max(80), comment: z.string().trim().min(3, "Add a short note for your manager").max(2000), preferredLwd: z.string().optional() });

/** Profile ⋮ → Resign from job. */
export async function resign(input: unknown): Promise<Res> {
  const v = await requireViewer();
  if (await isPreviewing(v)) return { error: "You are previewing someone else. Only they can resign, from their own sign-in." };
  const p = Resign.safeParse(input);
  if (!p.success) return bad(p.error);
  const s = await getExitSettings();
  if (!s.allowResign) return { error: "Resignations are raised through HR. Please speak to them." };
  if (!s.resignationReasons.includes(p.data.reason)) return { error: "Pick a reason from the list." };
  return startExit(v, v.id, "resignation", p.data.reason, p.data.comment, todayIST(), p.data.preferredLwd || null, s);
}

const Initiate = z.object({
  employeeId: z.number().int().positive(), type: z.enum(["resignation", "termination"]), reason: z.string().trim().min(2).max(80),
  comment: z.string().trim().max(2000), noticeDate: Day, lastWorkingDay: Day.optional().or(z.literal("")),
});

/** HR (or the manager) starts an exit for someone: a termination, or a resignation received outside the HRMS. */
export async function initiateExit(input: unknown): Promise<Res> {
  const v = await requireViewer();
  const p = Initiate.safeParse(input);
  if (!p.success) return bad(p.error);
  const a = p.data;
  const e = await person(a.employeeId);
  if (!e || e.status === "exited") return { error: "Employee not found." };
  if (a.employeeId === v.id) return { error: "Use Resign from job on your own profile." };
  if (!v.isPeopleAdmin && e.managerId !== v.id) return { error: "Only HR or the reporting manager can start an exit." };
  const s = await getExitSettings();
  if (!(a.type === "termination" ? s.terminationReasons : s.resignationReasons).includes(a.reason)) return { error: "Pick a reason from the list." };
  return startExit(v, e.id, a.type, a.reason, a.comment || null, a.noticeDate, a.lastWorkingDay || null, s, true);
}

async function startExit(v: Viewer, employeeId: number, type: "resignation" | "termination", reason: string, comment: string | null, noticeDate: string, wanted: string | null, s: ExitSettings, onBehalf = false): Promise<Res> {
  const e = await person(employeeId);
  if (!e || e.status === "exited") return { error: "Employee not found." };
  if (await openExitFor(e.id)) return { error: `${onBehalf ? `${e.displayName} already has` : "You already have"} an exit in progress.` };
  const noticeDays = s.noticeDays[e.employmentType];
  const policyLwd = await lastWorkingDay(noticeDate, noticeDays, s);
  if (wanted) {
    if (wanted < noticeDate) return { error: "The last working day can't be before the notice date." };
    if (!onBehalf && wanted > policyLwd) return { error: `Your notice period ends on ${fD(policyLwd)}; pick that day or earlier.` };
    if (!onBehalf && !s.allowEarlyLwd && wanted !== policyLwd) return { error: "An earlier last working day isn't allowed. HR can change it during the review." };
  }
  const byHr = onBehalf && v.isPeopleAdmin;
  const reviewers = onBehalf && type === "resignation" && byHr ? [] : reviewersFor(s, e, type, byHr);
  const direct = !reviewers.length || s.review === "acknowledgement";
  const db = await getDb();
  const [x] = await db.insert(t.exits).values({
    employeeId: e.id, type, status: "under_review", requestedById: v.id, reason, comment, noticeDate, noticeDays, policyLwd,
    preferredLwd: wanted && wanted !== policyLwd ? wanted : null, lastWorkingDay: onBehalf && wanted ? wanted : policyLwd,
    reviewers, priorStatus: e.status, surveyRequired: s.surveyDefault ? 1 : 0,
  }).returning();
  const kind = type === "resignation" ? "resignation" : "termination";
  await logActivity(`exit:${x.id}`, me(v), onBehalf ? `Initiated ${kind}` : "Resigned", `${reason}${comment ? `: ${comment}` : ""}`);
  await audit(A(v), "EXIT_REQUESTED", "exit", x.id, `${kind} for ${e.displayName} (${reason}); notice ${noticeDate}, last day ${x.lastWorkingDay}`);
  const hr = await hrIds();
  await notify([e.id, e.managerId, ...hr], {
    title: onBehalf ? `${kind[0].toUpperCase()}${kind.slice(1)} initiated for ${e.displayName}` : `${e.displayName} has resigned`,
    body: `Reason: ${reason}. Notice date ${fD(noticeDate)}, last working day ${fD(x.lastWorkingDay)}${x.preferredLwd ? ` (asked for ${fD(x.preferredLwd)})` : ""}.`,
    link: `/org/exits/${x.id}`, ref: `exit:${x.id}`,
  }, me(v));
  if (direct) {
    if (reviewers.length) await logActivity(`exit:${x.id}`, null, "Acknowledgement only", "The settings ask reviewers to acknowledge, not approve, so the exit goes ahead.");
    await accept(v, x.id, { lastWorkingDay: x.lastWorkingDay, rehire: "undecided", survey: s.surveyDefault, templates: null, note: null });
    return done(onBehalf ? `Exit started for ${e.displayName}.` : "Resignation submitted.", x.id);
  }
  await openNextReview(x, e.displayName);
  return done(onBehalf ? `Sent for review. ${e.displayName}'s exit is under review.` : "Resignation submitted. Your manager has been told.", x.id);
}

/* ───────── Review: accept or retain ───────── */

const Review = z.object({
  exitId: z.number().int().positive(), decision: z.enum(["accept", "retain"]), note: z.string().trim().max(2000),
  lastWorkingDay: Day.optional(), rehire: z.enum(["yes", "no", "undecided"]).default("undecided"), survey: z.boolean().default(true),
  templates: z.array(z.number().int().positive()).max(50).nullable().default(null),
  /** From Org → Exits (HR): decides for every level still open. */
  final: z.boolean().default(false),
});

/** Take Exit Action. A manager's accept passes it to the next reviewer; the last reviewer (or HR completing the review) accepts it. */
export async function reviewExit(input: unknown): Promise<Res> {
  const v = await requireViewer();
  const p = Review.safeParse(input);
  if (!p.success) return bad(p.error);
  const a = p.data;
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.id, a.exitId));
  if (!x || x.status !== "under_review") return { error: "This exit is no longer under review." };
  if (x.employeeId === v.id) return { error: "You can't review your own exit." };
  const e = (await person(x.employeeId))!;
  const cur = x.reviewers.find((r) => r.status === "pending");
  const mine = cur && (cur.assigneeId ? cur.assigneeId === v.id : v.isPeopleAdmin);
  const final = a.final && v.isPeopleAdmin;
  if (!mine && !final) return { error: "This review is waiting for someone else." };
  if (a.decision === "retain" && a.note.length < 3) return { error: "Add a note on the discussion with the employee." };
  const stamp = { byId: v.id, by: v.name, at: new Date().toISOString(), note: a.note || undefined };
  if (cur && (mine || final)) Object.assign(cur, { status: "accepted", ...stamp });
  if (a.decision === "retain") {
    await db.update(t.exits).set({ status: "retained", reviewers: x.reviewers, reviewNote: a.note, reviewedById: v.id, reviewedAt: new Date(), closedAt: new Date(), closedById: v.id, closeNote: "Retained" }).where(eq(t.exits.id, x.id));
    await closeExitInbox(x.id, v.id, "Employee retained");
    await logActivity(`exit:${x.id}`, me(v), "Retained the employee", a.note);
    await audit(A(v), "EXIT_RETAINED", "exit", x.id, `${e.displayName} retained: ${a.note}`);
    await notify([e.id, e.managerId, ...(await hrIds())], { title: `${e.displayName}'s ${x.type} was not accepted: retained`, body: a.note, link: profileExit(e.id), ref: `exit:${x.id}` }, me(v));
    return done(`${e.displayName} is retained.`);
  }
  await autoClose(`exitreview:${x.id}:${cur?.level ?? 0}`, v.id, "Accepted");
  const left = x.reviewers.filter((r) => r.status === "waiting");
  if (!final && left.length) {
    await db.update(t.exits).set({ reviewers: x.reviewers }).where(eq(t.exits.id, x.id));
    await logActivity(`exit:${x.id}`, me(v), `Accepted (level ${cur?.level})`, a.note || null);
    await openNextReview({ ...x, reviewers: x.reviewers }, e.displayName);
    return done("Accepted. It now goes to the next reviewer.");
  }
  for (const r of x.reviewers) if (r.status !== "accepted") r.status = "skipped";
  await db.update(t.exits).set({ reviewers: x.reviewers }).where(eq(t.exits.id, x.id));
  await closeExitInbox(x.id, v.id, "Review completed");
  return accept(v, x.id, { lastWorkingDay: a.lastWorkingDay ?? x.lastWorkingDay, rehire: a.rehire, survey: a.survey, templates: a.templates, note: a.note || null });
}

/** Exit accepted: notice period starts, exit tasks go out, everyone concerned is told. */
async function accept(v: Viewer, exitId: number, o: { lastWorkingDay: string; rehire: "yes" | "no" | "undecided"; survey: boolean; templates: number[] | null; note: string | null }): Promise<Res> {
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.id, exitId));
  const e = (await person(x.employeeId))!;
  if (o.lastWorkingDay < x.noticeDate) return { error: "The last working day can't be before the notice date." };
  await db.update(t.exits).set({ status: "in_progress", lastWorkingDay: o.lastWorkingDay, rehire: o.rehire, surveyRequired: o.survey ? 1 : 0, reviewNote: o.note, reviewedById: v.id, reviewedAt: new Date() }).where(eq(t.exits.id, x.id));
  await db.update(t.employees).set({ status: "notice", exitDate: o.lastWorkingDay, updatedAt: new Date() }).where(eq(t.employees.id, e.id));
  const all = await db.select().from(t.exitTaskTemplates).where(eq(t.exitTaskTemplates.active, 1)).orderBy(asc(t.exitTaskTemplates.sort));
  const picked = o.templates ? all.filter((x) => o.templates!.includes(x.id)) : all;
  const today = todayIST();
  const managerOk = e.managerId && e.managerId !== e.id;
  for (const [i, tp] of picked.entries()) {
    const owner = tp.owner === "manager" && !managerOk ? "hr" : tp.owner;
    const assigneeId = owner === "employee" ? e.id : owner === "manager" ? e.managerId : null;
    const due = addDays(o.lastWorkingDay, -tp.daysBefore) < today ? today : addDays(o.lastWorkingDay, -tp.daysBefore);
    const [task] = await db.insert(t.exitTasks).values({ exitId: x.id, title: tp.title, description: tp.description, owner, assigneeId, dueDate: due, sort: i }).returning();
    await db.insert(t.inboxItems).values({
      kind: "exit.task", title: `Exit task: ${tp.title} · ${e.displayName}`, body: `${tp.description ?? ""} Due ${fD(due)}.`.trim(),
      assigneeId, assigneeRole: assigneeId ? null : "hr", subjectId: e.id, link: owner === "employee" ? profileExit(e.id) : `/org/exits/${x.id}`, dedupeKey: `exittask:${task.id}`,
    });
  }
  if (o.survey) {
    await db.insert(t.inboxItems).values({
      kind: "exit.survey", title: "Fill in your exit survey", body: "A few questions about your time here. Your answers go to HR only.",
      assigneeId: e.id, subjectId: e.id, link: profileExit(e.id), dedupeKey: `exitsurvey:${x.id}`,
    }).onConflictDoNothing();
  }
  await logActivity(`exit:${x.id}`, me(v), "Accepted", `Last working day ${fD(o.lastWorkingDay)} · ${picked.length} exit task(s)${o.survey ? " · exit survey sent" : ""}${o.note ? ` · ${o.note}` : ""}`);
  await audit(A(v), "EXIT_ACCEPTED", "exit", x.id, `${e.displayName}'s ${x.type} accepted; last working day ${o.lastWorkingDay}`);
  await notify([e.id, e.managerId, ...(await hrIds())], {
    title: `${e.displayName}'s ${x.type} is accepted`, body: `Last working day: ${fD(o.lastWorkingDay)}. Exit tasks have been assigned.`, link: `/org/exits/${x.id}`, ref: `exit:${x.id}`,
  }, me(v));
  await notify([e.id], { title: `Your last working day is ${fD(o.lastWorkingDay)}`, body: `Please finish your exit tasks${o.survey ? " and the exit survey" : ""} before then.`, link: profileExit(e.id), ref: `exit:${x.id}` }, me(v), true);
  return done(`${e.displayName}'s exit is in progress.`);
}

/* ───────── Employee: withdraw, survey ───────── */

export async function withdrawResignation(exitId: number, note: string): Promise<Res> {
  const v = await requireViewer();
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.id, Number(exitId)));
  if (!x || x.employeeId !== v.id || x.type !== "resignation") return { error: "Resignation not found." };
  if (x.status !== "under_review") return { error: "Your resignation is already accepted. Please speak to HR to withdraw it." };
  if (!(await getExitSettings()).allowWithdraw) return { error: "Withdrawing isn't allowed. Please speak to HR." };
  await db.update(t.exits).set({ status: "withdrawn", closedAt: new Date(), closedById: v.id, closeNote: note.trim() || "Withdrawn by the employee" }).where(eq(t.exits.id, x.id));
  await closeExitInbox(x.id, v.id, "Resignation withdrawn");
  await logActivity(`exit:${x.id}`, me(v), "Withdrew the resignation", note.trim() || null);
  await audit(A(v), "EXIT_WITHDRAWN", "exit", x.id, `${v.name} withdrew their resignation`);
  const e = (await person(v.id))!;
  await notify([e.managerId, ...(await hrIds())], { title: `${v.name} withdrew their resignation`, body: note.trim() || null, link: `/org/exits/${x.id}`, ref: `exit:${x.id}` }, me(v));
  return done("Resignation withdrawn.");
}

export async function submitExitSurvey(exitId: number, answers: Record<string, string>): Promise<Res> {
  const v = await requireViewer();
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.id, Number(exitId)));
  if (!x || x.employeeId !== v.id || x.status !== "in_progress") return { error: "There is no exit survey to fill." };
  if (x.surveyAt) return { error: "You have already sent your exit survey." };
  const clean: Record<string, string> = {};
  for (const q of SURVEY) {
    const val = String(answers?.[q.key] ?? "").trim().slice(0, 2000);
    if (q.kind === "choice" && val && !q.options!.includes(val)) return { error: "Pick an answer from the list." };
    if (q.kind === "rating" && val && !/^[1-5]$/.test(val)) return { error: "Ratings go from 1 to 5." };
    if (q.kind !== "text" && !val) return { error: `Please answer: ${q.q}` };
    clean[q.key] = val;
  }
  await db.update(t.exits).set({ survey: clean, surveyAt: new Date() }).where(eq(t.exits.id, x.id));
  await autoClose(`exitsurvey:${x.id}`, v.id, "Survey submitted");
  await logActivity(`exit:${x.id}`, me(v), "Sent the exit survey");
  await notify(await hrIds(), { title: `${v.name} sent their exit survey`, link: `/org/exits/${x.id}`, ref: `exit:${x.id}` }, me(v));
  return done("Thank you. Your answers have gone to HR.");
}

/* ───────── Exit tasks ───────── */

const TaskUpdate = z.object({ taskId: z.number().int().positive(), status: z.enum(["not_started", "in_progress", "done"]), note: z.string().trim().max(1000).default("") });

export async function updateExitTask(input: unknown): Promise<Res> {
  const v = await requireViewer();
  const p = TaskUpdate.safeParse(input);
  if (!p.success) return bad(p.error);
  const db = await getDb();
  const [row] = await db.select({ task: t.exitTasks, x: t.exits }).from(t.exitTasks).innerJoin(t.exits, eq(t.exitTasks.exitId, t.exits.id)).where(eq(t.exitTasks.id, p.data.taskId));
  if (!row) return { error: "Task not found." };
  const { task, x } = row;
  if (!["in_progress", "exited"].includes(x.status)) return { error: "This exit is closed." };
  if (!(v.isPeopleAdmin || task.assigneeId === v.id)) return { error: "This task is assigned to someone else." };
  const isDone = p.data.status === "done";
  await db.update(t.exitTasks).set({ status: p.data.status, note: p.data.note || task.note, completedById: isDone ? v.id : null, completedAt: isDone ? new Date() : null }).where(eq(t.exitTasks.id, task.id));
  if (isDone) await autoClose(`exittask:${task.id}`, v.id, p.data.note || "Done");
  else await db.update(t.inboxItems).set({ status: "pending", closedAt: null, closedById: null, closeNote: null }).where(eq(t.inboxItems.dedupeKey, `exittask:${task.id}`));
  await logActivity(`exit:${x.id}`, me(v), `Task “${task.title}”: ${p.data.status.replace("_", " ")}`, p.data.note || null);
  if (isDone) {
    const left = await db.select({ id: t.exitTasks.id }).from(t.exitTasks).where(and(eq(t.exitTasks.exitId, x.id), ne(t.exitTasks.status, "done")));
    if (!left.length) {
      const e = await person(x.employeeId);
      await notify(await hrIds(), { title: `All exit tasks done for ${e?.displayName}`, link: `/org/exits/${x.id}`, ref: `exit:${x.id}` }, me(v), true);
    }
  }
  return done(isDone ? "Task done." : "Task updated.");
}

const NewTask = z.object({ exitId: z.number().int().positive(), title: z.string().trim().min(3, "Name the task").max(120), owner: z.enum(["employee", "manager", "hr"]), dueDate: Day });

export async function addExitTask(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = NewTask.safeParse(input);
  if (!p.success) return bad(p.error);
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.id, p.data.exitId));
  if (!x || x.status !== "in_progress") return { error: "Tasks can be added while the exit is in progress." };
  const e = (await person(x.employeeId))!;
  const owner = p.data.owner === "manager" && !e.managerId ? "hr" : p.data.owner;
  const assigneeId = owner === "employee" ? e.id : owner === "manager" ? e.managerId : null;
  const [task] = await db.insert(t.exitTasks).values({ exitId: x.id, title: p.data.title, owner, assigneeId, dueDate: p.data.dueDate, sort: 99 }).returning();
  await db.insert(t.inboxItems).values({
    kind: "exit.task", title: `Exit task: ${task.title} · ${e.displayName}`, body: `Due ${fD(task.dueDate)}.`, assigneeId, assigneeRole: assigneeId ? null : "hr",
    subjectId: e.id, link: owner === "employee" ? profileExit(e.id) : `/org/exits/${x.id}`, dedupeKey: `exittask:${task.id}`,
  });
  await logActivity(`exit:${x.id}`, me(v), `Added task “${task.title}”`);
  if (assigneeId) await notify([assigneeId], { title: `New exit task: ${task.title}`, body: `For ${e.displayName}'s exit, due ${fD(task.dueDate)}.`, link: "/inbox", ref: `exit:${x.id}` }, me(v));
  return done("Task added.");
}

/* ───────── HR: change dates, cancel, settle, reassign, remind ───────── */

const Dates = z.object({ exitId: z.number().int().positive(), lastWorkingDay: Day, rehire: z.enum(["yes", "no", "undecided"]), note: z.string().trim().max(1000).default("") });

export async function updateExitDetails(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Dates.safeParse(input);
  if (!p.success) return bad(p.error);
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.id, p.data.exitId));
  if (!x || !["under_review", "in_progress"].includes(x.status)) return { error: "Only an open exit can be changed." };
  if (p.data.lastWorkingDay < x.noticeDate) return { error: "The last working day can't be before the notice date." };
  if (p.data.lastWorkingDay < todayIST()) return { error: "Pick today or a later date. Past dates would end the exit at once." };
  await db.update(t.exits).set({ lastWorkingDay: p.data.lastWorkingDay, rehire: p.data.rehire }).where(eq(t.exits.id, x.id));
  if (x.status === "in_progress") await db.update(t.employees).set({ exitDate: p.data.lastWorkingDay }).where(eq(t.employees.id, x.employeeId));
  const e = (await person(x.employeeId))!;
  if (p.data.lastWorkingDay !== x.lastWorkingDay) {
    await logActivity(`exit:${x.id}`, me(v), "Changed the last working day", `${fD(x.lastWorkingDay)} → ${fD(p.data.lastWorkingDay)}${p.data.note ? ` · ${p.data.note}` : ""}`);
    await notify([e.id, e.managerId], { title: `${e.displayName}'s last working day is now ${fD(p.data.lastWorkingDay)}`, body: p.data.note || null, link: profileExit(e.id), ref: `exit:${x.id}` }, me(v));
  }
  if (p.data.rehire !== x.rehire) await logActivity(`exit:${x.id}`, me(v), `Rehire eligibility: ${p.data.rehire}`);
  await audit(A(v), "EXIT_UPDATED", "exit", x.id, `Exit details updated for ${e.displayName}`, { lastWorkingDay: { from: x.lastWorkingDay, to: p.data.lastWorkingDay }, rehire: { from: x.rehire, to: p.data.rehire } });
  return done("Exit details saved.");
}

/** Cancel and rejoin: the exit is reverted and the person goes back to their earlier status. */
export async function cancelExit(exitId: number, note: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  if (note.trim().length < 3) return { error: "Add a reason." };
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.id, Number(exitId)));
  if (!x || !["under_review", "in_progress"].includes(x.status)) return { error: "Only an open exit can be cancelled." };
  await db.update(t.exits).set({ status: "retained", closedAt: new Date(), closedById: v.id, closeNote: `Cancelled and rejoined: ${note.trim()}` }).where(eq(t.exits.id, x.id));
  await db.update(t.employees).set({ status: x.priorStatus as t.Employee["status"], exitDate: null, updatedAt: new Date() }).where(eq(t.employees.id, x.employeeId));
  await closeExitInbox(x.id, v.id, "Exit cancelled");
  const e = (await person(x.employeeId))!;
  await logActivity(`exit:${x.id}`, me(v), "Cancelled the exit (rejoined)", note.trim());
  await audit(A(v), "EXIT_CANCELLED", "exit", x.id, `Exit cancelled for ${e.displayName}: ${note.trim()}`);
  await notify([e.id, e.managerId, ...(await hrIds())], { title: `${e.displayName}'s exit was cancelled`, body: note.trim(), link: profileExit(e.id), ref: `exit:${x.id}` }, me(v));
  return done(`${e.displayName} stays on. The exit is under Reverted Exits.`);
}

const Fnf = z.object({ exitId: z.number().int().positive(), settled: z.boolean(), on: Day.optional(), note: z.string().trim().max(1000).default("") });

/** Full and final is paid outside the HRMS (there is no payroll here yet); this records that it was done. */
export async function setFnf(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Fnf.safeParse(input);
  if (!p.success) return bad(p.error);
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.id, p.data.exitId));
  if (!x || !["in_progress", "exited"].includes(x.status)) return { error: "Exit not found." };
  if (p.data.settled && !p.data.on) return { error: "Enter the settlement date." };
  await db.update(t.exits).set({ fnfStatus: p.data.settled ? "settled" : "pending", fnfSettledOn: p.data.settled ? p.data.on : null, fnfNote: p.data.note || null }).where(eq(t.exits.id, x.id));
  await logActivity(`exit:${x.id}`, me(v), p.data.settled ? `Full and final settled on ${fD(p.data.on!)}` : "Full and final marked pending again", p.data.note || null);
  await audit(A(v), "EXIT_FNF", "exit", x.id, p.data.settled ? `FnF settled ${p.data.on}` : "FnF reopened");
  return done(p.data.settled ? "Full and final recorded as settled." : "Marked as pending.");
}

export async function reassignReportees(exitId: number, managerId: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.id, Number(exitId)));
  if (!x) return { error: "Exit not found." };
  const m = await person(Number(managerId));
  if (!m || m.status === "exited" || m.id === x.employeeId) return { error: "Pick someone who is staying." };
  const moved = await db.update(t.employees).set({ managerId: m.id, updatedAt: new Date() })
    .where(and(eq(t.employees.managerId, x.employeeId), ne(t.employees.status, "exited"), ne(t.employees.id, m.id))).returning({ id: t.employees.id, name: t.employees.displayName });
  if (!moved.length) return { error: "No reportees to move." };
  // Their pending approvals move too.
  await db.update(t.inboxItems).set({ assigneeId: m.id }).where(and(eq(t.inboxItems.status, "pending"), eq(t.inboxItems.assigneeId, x.employeeId), inArray(t.inboxItems.subjectId, moved.map((r) => r.id))));
  const e = (await person(x.employeeId))!;
  await logActivity(`exit:${x.id}`, me(v), `Moved ${moved.length} reportee(s) to ${m.displayName}`, moved.map((r) => r.name).join(", "));
  await audit(A(v), "UPDATE", "employee", x.employeeId, `Reportees of ${e.displayName} moved to ${m.displayName}: ${moved.map((r) => r.name).join(", ")}`);
  await notify([m.id, ...moved.map((r) => r.id)], { title: `Reporting change: ${moved.length === 1 ? moved[0].name : `${moved.length} people`} now report to ${m.displayName}`, body: `Because ${e.displayName} is leaving.`, link: "/team", ref: `exit:${x.id}` }, me(v));
  return done(`${moved.length} reportee(s) now report to ${m.displayName}.`);
}

/** Select all → Send reminder: nudges whoever each selected exit is waiting on. */
export async function sendExitReminders(exitIds: number[]): Promise<Res> {
  const v = await requirePeopleAdmin();
  const ids = z.array(z.number().int().positive()).min(1, "Select at least one exit").max(500).safeParse(exitIds);
  if (!ids.success) return bad(ids.error);
  const db = await getDb();
  const rows = await db.select({ x: t.exits, name: t.employees.displayName }).from(t.exits).innerJoin(t.employees, eq(t.exits.employeeId, t.employees.id)).where(inArray(t.exits.id, ids.data));
  let sent = 0;
  const hr = await hrIds();
  for (const { x, name } of rows) {
    if (x.status === "under_review") {
      const cur = x.reviewers.find((r) => r.status === "pending");
      const to = cur?.assigneeId ? [cur.assigneeId] : hr;
      await notify(to, { title: `Reminder: ${name}'s ${x.type} is waiting for your review`, link: "/inbox", ref: `exit:${x.id}` }, me(v)); sent += to.length;
    } else if (x.status === "in_progress") {
      const open = await db.select().from(t.exitTasks).where(and(eq(t.exitTasks.exitId, x.id), ne(t.exitTasks.status, "done")));
      for (const task of open) {
        const to = task.assigneeId ? [task.assigneeId] : hr;
        await notify(to, { title: `Reminder: exit task “${task.title}” for ${name}`, body: `Due ${fD(task.dueDate)}.`, link: "/inbox", ref: `exit:${x.id}` }, me(v)); sent += to.length;
      }
    }
    await logActivity(`exit:${x.id}`, me(v), "Sent a reminder");
  }
  return done(sent ? `Sent ${sent} reminder${sent === 1 ? "" : "s"}.` : "Nothing is waiting on anyone for these exits.");
}

/* ───────── Settings and templates ───────── */

export async function saveExitSettings(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = exitSettings.safeParse(input);
  if (!p.success) return bad(p.error);
  const db = await getDb();
  await db.insert(t.settings).values({ key: "exit", value: p.data }).onConflictDoUpdate({ target: t.settings.key, set: { value: p.data, updatedAt: new Date() } });
  await audit(A(v), "UPDATE", "settings", "exit", "Updated exit settings");
  return done("Exit settings saved.");
}

const Tpl = z.object({ id: z.number().int().positive().nullable(), title: z.string().trim().min(3, "Name the task").max(120), description: z.string().trim().max(500), owner: z.enum(["employee", "manager", "hr"]), daysBefore: z.number().int().min(0).max(90), active: z.boolean() });

export async function saveExitTemplate(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Tpl.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, ...a } = p.data;
  const db = await getDb();
  const row = { title: a.title, description: a.description || null, owner: a.owner, daysBefore: a.daysBefore, active: a.active ? 1 : 0 };
  if (id) await db.update(t.exitTaskTemplates).set(row).where(eq(t.exitTaskTemplates.id, id));
  else await db.insert(t.exitTaskTemplates).values({ ...row, sort: 99 });
  await audit(A(v), id ? "UPDATE" : "CREATE", "exit_task_template", id, `${id ? "Updated" : "Added"} exit task template “${a.title}”`);
  return done("Task template saved.");
}

export async function deleteExitTemplate(id: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [row] = await db.delete(t.exitTaskTemplates).where(eq(t.exitTaskTemplates.id, Number(id))).returning();
  if (!row) return { error: "Template not found." };
  await audit(A(v), "DELETE", "exit_task_template", id, `Deleted exit task template “${row.title}”`);
  return done("Template deleted. Tasks already given out stay as they are.");
}
