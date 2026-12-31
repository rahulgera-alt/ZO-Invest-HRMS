"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { getCoreState, getLifecycleState } from "@/lib/api-store";
import type * as T from "@/lib/types";
import { requirePeopleAdmin, requireViewer, type Viewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { autoClose } from "@/lib/inbox";
import { exitSettings, SURVEY, type ExitSettings } from "@/lib/exit-rules";
import { closeExitInbox, getExitSettings, lastWorkingDay, openExitFor } from "@/lib/exits";
import { hrIds, logActivity, notify } from "@/lib/notify";
import { addDays, todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { isPreviewing } from "@/lib/target";

type Res = { ok?: string; error?: string; id?: string };
const done = (ok: string, id?: string): Res => { revalidatePath("/", "layout"); return { ok, id }; };
const bad = (e: z.ZodError): Res => ({ error: e.issues[0]?.message ?? "Check the form." });
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const me = (v: Viewer) => ({ id: v.id, name: v.name });
const A = (v: Viewer) => ({ actorId: v.id, actorLabel: v.name });

async function person(id: string) {
  const { employees } = await getCoreState();
  return employees.find((e) => e.id === id) ?? null;
}
const profileExit = (id: string) => `/people/${id}?tab=exit`;

async function openNextReview(x: T.Exit, name: string) {
  const next = x.reviewers.find((r) => r.status === "pending" || r.status === "waiting");
  if (!next) return null;
  next.status = "pending";
  await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(x.id)}`, { reviewers: x.reviewers });
  await backendJson("POST", "/api/hrms/inbox", {
    kind: "exit.review", title: `${name}: ${x.type === "resignation" ? "Resignation" : "Termination"} review`,
    body: `${x.reason}${x.comment ? ` · “${x.comment}”` : ""}`, assigneeId: next.assigneeId, assigneeRole: next.assigneeId ? null : "hr",
    subjectId: x.employeeId, link: `/org/exits/${x.id}`, dedupeKey: `exitreview:${x.id}:${next.level}`,
  });
  const to = next.assigneeId ? [next.assigneeId] : await hrIds();
  await notify(to, { title: `${name}'s ${x.type} is waiting for your review`, body: `Notice date ${fD(x.noticeDate)}, last working day ${fD(x.lastWorkingDay)}.`, link: "/inbox", ref: `exit:${x.id}` });
  return next;
}

function reviewersFor(s: ExitSettings, e: T.Employee, type: "resignation" | "termination", byHr: boolean): T.ExitReviewer[] {
  if (type === "termination") return byHr || !s.terminationApproval ? [] : [{ level: 1, who: "hr", assigneeId: null, status: "waiting" }];
  const out: T.ExitReviewer[] = [];
  for (const who of s.approvers) {
    if (who === "manager" && (!e.managerId || e.managerId === e.id)) continue;
    out.push({ level: out.length + 1, who, assigneeId: who === "manager" ? e.managerId : null, status: "waiting" });
  }
  return out.length ? out : [{ level: 1, who: "hr", assigneeId: null, status: "waiting" }];
}

/* ───────── Request ───────── */

const Resign = z.object({ reason: z.string().trim().min(2, "Pick a reason").max(80), comment: z.string().trim().min(3, "Add a short note for your manager").max(2000), preferredLwd: z.string().optional() });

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
  employeeId: z.string().min(1), type: z.enum(["resignation", "termination"]), reason: z.string().trim().min(2).max(80),
  comment: z.string().trim().max(2000), noticeDate: Day, lastWorkingDay: Day.optional().or(z.literal("")),
});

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

async function startExit(v: Viewer, employeeId: string, type: "resignation" | "termination", reason: string, comment: string | null, noticeDate: string, wanted: string | null, s: ExitSettings, onBehalf = false): Promise<Res> {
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
  const lwd = onBehalf && wanted ? wanted : policyLwd;
  const preferredLwd = wanted && wanted !== policyLwd ? wanted : null;
  const created = await backendJson<{ externalId: string }>("POST", "/api/hrms/exits", {
    employeeId: e.id, type, reason, comment: comment ?? undefined, noticeDate, preferredLwd: lwd, noticeDaysOverride: noticeDays,
  });
  await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(created.externalId)}`, {
    status: "under_review", reviewers, preferredLwd, lastWorkingDay: lwd, surveyRequired: s.surveyDefault,
  });
  const x: T.Exit = {
    id: created.externalId, employeeId: e.id, type, status: "under_review", requestedById: v.id, reason, comment,
    noticeDate, noticeDays, policyLwd, preferredLwd, lastWorkingDay: lwd, reviewers, reviewNote: null,
    reviewedById: null, reviewedAt: null, rehire: "undecided", surveyRequired: s.surveyDefault ? 1 : 0,
    survey: null, surveyAt: null, priorStatus: e.status, fnfStatus: "pending", fnfSettledOn: null,
    fnfNote: null, closedAt: null, closedById: null, closeNote: null, createdAt: new Date(),
  };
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
    await accept(v, x, { lastWorkingDay: x.lastWorkingDay, rehire: "undecided", survey: s.surveyDefault, templates: null, note: null });
    return done(onBehalf ? `Exit started for ${e.displayName}.` : "Resignation submitted.", x.id);
  }
  await openNextReview(x, e.displayName);
  return done(onBehalf ? `Sent for review. ${e.displayName}'s exit is under review.` : "Resignation submitted. Your manager has been told.", x.id);
}

/* ───────── Review: accept or retain ───────── */

const Review = z.object({
  exitId: z.string().min(1), decision: z.enum(["accept", "retain"]), note: z.string().trim().max(2000),
  lastWorkingDay: Day.optional(), rehire: z.enum(["yes", "no", "undecided"]).default("undecided"), survey: z.boolean().default(true),
  templates: z.array(z.string().min(1)).max(50).nullable().default(null),
  final: z.boolean().default(false),
});

export async function reviewExit(input: unknown): Promise<Res> {
  const v = await requireViewer();
  const p = Review.safeParse(input);
  if (!p.success) return bad(p.error);
  const a = p.data;
  const { exits } = await getLifecycleState();
  const x = exits.find((r) => r.id === a.exitId);
  if (!x || x.status !== "under_review") return { error: "This exit is no longer under review." };
  if (x.employeeId === v.id) return { error: "You can't review your own exit." };
  const e = (await person(x.employeeId))!;
  const reviewers = x.reviewers.map((r) => ({ ...r }));
  const cur = reviewers.find((r) => r.status === "pending");
  const mine = cur && (cur.assigneeId ? cur.assigneeId === v.id : v.isPeopleAdmin);
  const final = a.final && v.isPeopleAdmin;
  if (!mine && !final) return { error: "This review is waiting for someone else." };
  if (a.decision === "retain" && a.note.length < 3) return { error: "Add a note on the discussion with the employee." };
  const stamp = { byId: v.id, by: v.name, at: new Date().toISOString(), note: a.note || undefined };
  if (cur && (mine || final)) Object.assign(cur, { status: "accepted", ...stamp });
  if (a.decision === "retain") {
    await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(x.id)}`, { status: "retained", reviewers, reviewNote: a.note, closeNote: "Retained" });
    await closeExitInbox(x.id, v.id, "Employee retained");
    await logActivity(`exit:${x.id}`, me(v), "Retained the employee", a.note);
    await audit(A(v), "EXIT_RETAINED", "exit", x.id, `${e.displayName} retained: ${a.note}`);
    await notify([e.id, e.managerId, ...(await hrIds())], { title: `${e.displayName}'s ${x.type} was not accepted: retained`, body: a.note, link: profileExit(e.id), ref: `exit:${x.id}` }, me(v));
    return done(`${e.displayName} is retained.`);
  }
  await autoClose(`exitreview:${x.id}:${cur?.level ?? 0}`, v.id, "Accepted");
  const left = reviewers.filter((r) => r.status === "waiting");
  if (!final && left.length) {
    await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(x.id)}`, { reviewers });
    await logActivity(`exit:${x.id}`, me(v), `Accepted (level ${cur?.level})`, a.note || null);
    await openNextReview({ ...x, reviewers }, e.displayName);
    return done("Accepted. It now goes to the next reviewer.");
  }
  for (const r of reviewers) if (r.status !== "accepted") r.status = "skipped";
  await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(x.id)}`, { reviewers });
  await closeExitInbox(x.id, v.id, "Review completed");
  return accept(v, { ...x, reviewers }, { lastWorkingDay: a.lastWorkingDay ?? x.lastWorkingDay, rehire: a.rehire, survey: a.survey, templates: a.templates, note: a.note || null });
}

async function accept(v: Viewer, x: T.Exit, o: { lastWorkingDay: string; rehire: "yes" | "no" | "undecided"; survey: boolean; templates: string[] | null; note: string | null }): Promise<Res> {
  const e = (await person(x.employeeId))!;
  if (o.lastWorkingDay < x.noticeDate) return { error: "The last working day can't be before the notice date." };
  await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(x.id)}`, {
    status: "in_progress", lastWorkingDay: o.lastWorkingDay, rehire: o.rehire, surveyRequired: o.survey, reviewNote: o.note,
  });
  await backendJson("PATCH", `/api/hrms/employees/${encodeURIComponent(e.id)}`, { hrmsStatus: "notice", exitDate: o.lastWorkingDay });
  const { exitTaskTemplates, exitTasks } = await getLifecycleState();
  const existingTasks = exitTasks.filter((tk) => tk.exitId === x.id);
  const all = exitTaskTemplates.filter((tp) => tp.active).sort((a, b) => a.sort - b.sort);
  const picked = o.templates ? all.filter((tp) => o.templates!.includes(tp.id)) : all;
  const today = todayIST();
  const managerOk = e.managerId && e.managerId !== e.id;
  if (!existingTasks.length) {
    for (const [i, tp] of picked.entries()) {
      const owner = tp.owner === "manager" && !managerOk ? "hr" : tp.owner;
      const assigneeId = owner === "employee" ? e.id : owner === "manager" ? e.managerId : null;
      const due = addDays(o.lastWorkingDay, -tp.daysBefore) < today ? today : addDays(o.lastWorkingDay, -tp.daysBefore);
      const task = await backendJson<{ externalId: string }>("POST", `/api/hrms/exits/${encodeURIComponent(x.id)}/tasks`, { title: tp.title, description: tp.description ?? undefined, owner, assigneeId, dueDate: due, sort: i });
      await backendJson("POST", "/api/hrms/inbox", {
        kind: "exit.task", title: `Exit task: ${tp.title} · ${e.displayName}`, body: `${tp.description ?? ""} Due ${fD(due)}.`.trim(),
        assigneeId, assigneeRole: assigneeId ? null : "hr", subjectId: e.id, link: owner === "employee" ? profileExit(e.id) : `/org/exits/${x.id}`, dedupeKey: `exittask:${task.externalId}`,
      });
    }
  }
  if (o.survey) {
    await backendJson("POST", "/api/hrms/inbox", {
      kind: "exit.survey", title: "Fill in your exit survey", body: "A few questions about your time here. Your answers go to HR only.",
      assigneeId: e.id, subjectId: e.id, link: profileExit(e.id), dedupeKey: `exitsurvey:${x.id}`,
    });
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

export async function withdrawResignation(exitId: string, note: string): Promise<Res> {
  const v = await requireViewer();
  const { exits } = await getLifecycleState();
  const x = exits.find((r) => r.id === exitId);
  if (!x || x.employeeId !== v.id || x.type !== "resignation") return { error: "Resignation not found." };
  if (x.status !== "under_review") return { error: "Your resignation is already accepted. Please speak to HR to withdraw it." };
  if (!(await getExitSettings()).allowWithdraw) return { error: "Withdrawing isn't allowed. Please speak to HR." };
  await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(x.id)}`, { status: "withdrawn", closeNote: note.trim() || "Withdrawn by the employee" });
  await closeExitInbox(x.id, v.id, "Resignation withdrawn");
  await logActivity(`exit:${x.id}`, me(v), "Withdrew the resignation", note.trim() || null);
  await audit(A(v), "EXIT_WITHDRAWN", "exit", x.id, `${v.name} withdrew their resignation`);
  const e = (await person(v.id))!;
  await notify([e.managerId, ...(await hrIds())], { title: `${v.name} withdrew their resignation`, body: note.trim() || null, link: `/org/exits/${x.id}`, ref: `exit:${x.id}` }, me(v));
  return done("Resignation withdrawn.");
}

export async function submitExitSurvey(exitId: string, answers: Record<string, string>): Promise<Res> {
  const v = await requireViewer();
  const { exits } = await getLifecycleState();
  const x = exits.find((r) => r.id === exitId);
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
  await backendJson("POST", `/api/hrms/exits/${encodeURIComponent(x.id)}/survey`, { survey: clean });
  await autoClose(`exitsurvey:${x.id}`, v.id, "Survey submitted");
  await logActivity(`exit:${x.id}`, me(v), "Sent the exit survey");
  await notify(await hrIds(), { title: `${v.name} sent their exit survey`, link: `/org/exits/${x.id}`, ref: `exit:${x.id}` }, me(v));
  return done("Thank you. Your answers have gone to HR.");
}

/* ───────── Exit tasks ───────── */

const TaskUpdate = z.object({ taskId: z.string().min(1), status: z.enum(["not_started", "in_progress", "done"]), note: z.string().trim().max(1000).default("") });

export async function updateExitTask(input: unknown): Promise<Res> {
  const v = await requireViewer();
  const p = TaskUpdate.safeParse(input);
  if (!p.success) return bad(p.error);
  const { exitTasks, exits } = await getLifecycleState();
  const task = exitTasks.find((tk) => tk.id === p.data.taskId);
  const x = task ? exits.find((r) => r.id === task.exitId) : undefined;
  if (!task || !x) return { error: "Task not found." };
  if (!["in_progress", "exited"].includes(x.status)) return { error: "This exit is closed." };
  if (!(v.isPeopleAdmin || task.assigneeId === v.id)) return { error: "This task is assigned to someone else." };
  const isDone = p.data.status === "done";
  await backendJson("PATCH", `/api/hrms/exits/tasks/${encodeURIComponent(task.id)}`, { status: p.data.status, note: p.data.note || task.note || undefined });
  if (isDone) await autoClose(`exittask:${task.id}`, v.id, p.data.note || "Done");
  else await backendJson("POST", "/api/hrms/inbox/reopen-key", { dedupeKey: `exittask:${task.id}` });
  await logActivity(`exit:${x.id}`, me(v), `Task “${task.title}”: ${p.data.status.replace("_", " ")}`, p.data.note || null);
  if (isDone) {
    const left = exitTasks.some((tk) => tk.exitId === x.id && tk.id !== task.id && tk.status !== "done");
    if (!left) {
      const e = await person(x.employeeId);
      await notify(await hrIds(), { title: `All exit tasks done for ${e?.displayName}`, link: `/org/exits/${x.id}`, ref: `exit:${x.id}` }, me(v), true);
    }
  }
  return done(isDone ? "Task done." : "Task updated.");
}

const NewTask = z.object({ exitId: z.string().min(1), title: z.string().trim().min(3, "Name the task").max(120), owner: z.enum(["employee", "manager", "hr"]), dueDate: Day });

export async function addExitTask(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = NewTask.safeParse(input);
  if (!p.success) return bad(p.error);
  const { exits } = await getLifecycleState();
  const x = exits.find((r) => r.id === p.data.exitId);
  if (!x || x.status !== "in_progress") return { error: "Tasks can be added while the exit is in progress." };
  const e = (await person(x.employeeId))!;
  const owner = p.data.owner === "manager" && !e.managerId ? "hr" : p.data.owner;
  const assigneeId = owner === "employee" ? e.id : owner === "manager" ? e.managerId : null;
  const task = await backendJson<{ externalId: string }>("POST", `/api/hrms/exits/${encodeURIComponent(x.id)}/tasks`, { title: p.data.title, owner, assigneeId, dueDate: p.data.dueDate, sort: 99 });
  await backendJson("POST", "/api/hrms/inbox", {
    kind: "exit.task", title: `Exit task: ${p.data.title} · ${e.displayName}`, body: `Due ${fD(p.data.dueDate)}.`, assigneeId, assigneeRole: assigneeId ? null : "hr",
    subjectId: e.id, link: owner === "employee" ? profileExit(e.id) : `/org/exits/${x.id}`, dedupeKey: `exittask:${task.externalId}`,
  });
  await logActivity(`exit:${x.id}`, me(v), `Added task “${p.data.title}”`);
  if (assigneeId) await notify([assigneeId], { title: `New exit task: ${p.data.title}`, body: `For ${e.displayName}'s exit, due ${fD(p.data.dueDate)}.`, link: "/inbox", ref: `exit:${x.id}` }, me(v));
  return done("Task added.");
}

/* ───────── HR: change dates, cancel, settle, reassign, remind ───────── */

const Dates = z.object({ exitId: z.string().min(1), lastWorkingDay: Day, rehire: z.enum(["yes", "no", "undecided"]), note: z.string().trim().max(1000).default("") });

export async function updateExitDetails(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Dates.safeParse(input);
  if (!p.success) return bad(p.error);
  const { exits } = await getLifecycleState();
  const x = exits.find((r) => r.id === p.data.exitId);
  if (!x || !["under_review", "in_progress"].includes(x.status)) return { error: "Only an open exit can be changed." };
  if (p.data.lastWorkingDay < x.noticeDate) return { error: "The last working day can't be before the notice date." };
  if (p.data.lastWorkingDay < todayIST()) return { error: "Pick today or a later date. Past dates would end the exit at once." };
  await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(x.id)}`, { lastWorkingDay: p.data.lastWorkingDay, rehire: p.data.rehire });
  if (x.status === "in_progress") await backendJson("PATCH", `/api/hrms/employees/${encodeURIComponent(x.employeeId)}`, { exitDate: p.data.lastWorkingDay });
  const e = (await person(x.employeeId))!;
  if (p.data.lastWorkingDay !== x.lastWorkingDay) {
    await logActivity(`exit:${x.id}`, me(v), "Changed the last working day", `${fD(x.lastWorkingDay)} → ${fD(p.data.lastWorkingDay)}${p.data.note ? ` · ${p.data.note}` : ""}`);
    await notify([e.id, e.managerId], { title: `${e.displayName}'s last working day is now ${fD(p.data.lastWorkingDay)}`, body: p.data.note || null, link: profileExit(e.id), ref: `exit:${x.id}` }, me(v));
  }
  if (p.data.rehire !== x.rehire) await logActivity(`exit:${x.id}`, me(v), `Rehire eligibility: ${p.data.rehire}`);
  await audit(A(v), "EXIT_UPDATED", "exit", x.id, `Exit details updated for ${e.displayName}`, { lastWorkingDay: { from: x.lastWorkingDay, to: p.data.lastWorkingDay }, rehire: { from: x.rehire, to: p.data.rehire } });
  return done("Exit details saved.");
}

export async function cancelExit(exitId: string, note: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  if (note.trim().length < 3) return { error: "Add a reason." };
  const { exits } = await getLifecycleState();
  const x = exits.find((r) => r.id === exitId);
  if (!x || !["under_review", "in_progress"].includes(x.status)) return { error: "Only an open exit can be cancelled." };
  await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(x.id)}`, { status: "retained", closeNote: `Cancelled and rejoined: ${note.trim()}` });
  await backendJson("PATCH", `/api/hrms/employees/${encodeURIComponent(x.employeeId)}`, { hrmsStatus: x.priorStatus, exitDate: null });
  await closeExitInbox(x.id, v.id, "Exit cancelled");
  const e = (await person(x.employeeId))!;
  await logActivity(`exit:${x.id}`, me(v), "Cancelled the exit (rejoined)", note.trim());
  await audit(A(v), "EXIT_CANCELLED", "exit", x.id, `Exit cancelled for ${e.displayName}: ${note.trim()}`);
  await notify([e.id, e.managerId, ...(await hrIds())], { title: `${e.displayName}'s exit was cancelled`, body: note.trim(), link: profileExit(e.id), ref: `exit:${x.id}` }, me(v));
  return done(`${e.displayName} stays on. The exit is under Reverted Exits.`);
}

const Fnf = z.object({ exitId: z.string().min(1), settled: z.boolean(), on: Day.optional(), note: z.string().trim().max(1000).default("") });

export async function setFnf(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Fnf.safeParse(input);
  if (!p.success) return bad(p.error);
  const { exits } = await getLifecycleState();
  const x = exits.find((r) => r.id === p.data.exitId);
  if (!x || !["in_progress", "exited"].includes(x.status)) return { error: "Exit not found." };
  if (p.data.settled && !p.data.on) return { error: "Enter the settlement date." };
  await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(x.id)}`, { fnfStatus: p.data.settled ? "settled" : "pending", fnfSettledOn: p.data.settled ? p.data.on : null, fnfNote: p.data.note || null });
  await logActivity(`exit:${x.id}`, me(v), p.data.settled ? `Full and final settled on ${fD(p.data.on!)}` : "Full and final marked pending again", p.data.note || null);
  await audit(A(v), "EXIT_FNF", "exit", x.id, p.data.settled ? `FnF settled ${p.data.on}` : "FnF reopened");
  return done(p.data.settled ? "Full and final recorded as settled." : "Marked as pending.");
}

export async function reassignReportees(exitId: string, managerId: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const [{ exits }, { employees }] = await Promise.all([getLifecycleState(), getCoreState()]);
  const x = exits.find((r) => r.id === exitId);
  if (!x) return { error: "Exit not found." };
  const m = employees.find((e) => e.id === managerId);
  if (!m || m.status === "exited" || m.id === x.employeeId) return { error: "Pick someone who is staying." };
  const moved = employees.filter((e) => e.managerId === x.employeeId && e.status !== "exited" && e.id !== m.id);
  if (!moved.length) return { error: "No reportees to move." };
  for (const r of moved) {
    await backendJson("PATCH", `/api/hrms/employees/${encodeURIComponent(r.id)}`, { managerId: m.id });
  }
  await backendJson("POST", "/api/hrms/inbox/reassign", { fromAssigneeId: x.employeeId, toAssigneeId: m.id, subjectIds: moved.map((r) => r.id) });
  const e = employees.find((emp) => emp.id === x.employeeId)!;
  await logActivity(`exit:${x.id}`, me(v), `Moved ${moved.length} reportee(s) to ${m.displayName}`, moved.map((r) => r.displayName).join(", "));
  await audit(A(v), "UPDATE", "employee", x.employeeId, `Reportees of ${e.displayName} moved to ${m.displayName}: ${moved.map((r) => r.displayName).join(", ")}`);
  await notify([m.id, ...moved.map((r) => r.id)], { title: `Reporting change: ${moved.length === 1 ? moved[0].displayName : `${moved.length} people`} now report to ${m.displayName}`, body: `Because ${e.displayName} is leaving.`, link: "/team", ref: `exit:${x.id}` }, me(v));
  return done(`${moved.length} reportee(s) now report to ${m.displayName}.`);
}

export async function sendExitReminders(exitIds: string[]): Promise<Res> {
  const v = await requirePeopleAdmin();
  const ids = z.array(z.string().min(1)).min(1, "Select at least one exit").max(500).safeParse(exitIds);
  if (!ids.success) return bad(ids.error);
  const [{ exits, exitTasks }, { employees }] = await Promise.all([getLifecycleState(), getCoreState()]);
  const em = new Map(employees.map((e) => [e.id, e]));
  const rows = exits.filter((x) => ids.data.includes(x.id));
  let sent = 0;
  const hr = await hrIds();
  for (const x of rows) {
    const name = em.get(x.employeeId)?.displayName ?? "Employee";
    if (x.status === "under_review") {
      const cur = x.reviewers.find((r) => r.status === "pending");
      const to = cur?.assigneeId ? [cur.assigneeId] : hr;
      await notify(to, { title: `Reminder: ${name}'s ${x.type} is waiting for your review`, link: "/inbox", ref: `exit:${x.id}` }, me(v)); sent += to.length;
    } else if (x.status === "in_progress") {
      const open = exitTasks.filter((tk) => tk.exitId === x.id && tk.status !== "done");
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
  await backendJson("PUT", "/api/hrms/settings/exit", { value: p.data });
  await audit(A(v), "UPDATE", "settings", "exit", "Updated exit settings");
  return done("Exit settings saved.");
}

const Tpl = z.object({ id: z.string().min(1).nullable(), title: z.string().trim().min(3, "Name the task").max(120), description: z.string().trim().max(500), owner: z.enum(["employee", "manager", "hr"]), daysBefore: z.number().int().min(0).max(90), active: z.boolean() });

export async function saveExitTemplate(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Tpl.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, ...a } = p.data;
  if (id) {
    await backendJson("PUT", `/api/hrms/exits/templates/${encodeURIComponent(id)}`, { title: a.title, description: a.description || null, owner: a.owner, daysBefore: a.daysBefore, active: a.active, sort: 99 });
  } else {
    await backendJson("POST", "/api/hrms/exits/templates", { title: a.title, description: a.description || undefined, owner: a.owner, daysBefore: a.daysBefore, active: a.active, sort: 99 });
  }
  await audit(A(v), id ? "UPDATE" : "CREATE", "exit_task_template", id, `${id ? "Updated" : "Added"} exit task template “${a.title}”`);
  return done("Task template saved.");
}

export async function deleteExitTemplate(id: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  try {
    await backendJson("DELETE", `/api/hrms/exits/templates/${encodeURIComponent(id)}`);
    await audit(A(v), "DELETE", "exit_task_template", id, `Deleted exit task template ${id}`);
    return done("Template deleted. Tasks already given out stay as they are.");
  } catch {
    return { error: "Template not found." };
  }
}
