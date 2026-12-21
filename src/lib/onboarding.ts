import "server-only";
import { cache } from "react";
import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import { addDays, todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { audit } from "@/lib/audit";
import { hrIds, logActivity, notify } from "@/lib/notify";
import { readOnboardingSettings, type OnboardingSettings } from "@/lib/onboarding-rules";

export const getOnboardingSettings = cache(async (): Promise<OnboardingSettings> => {
  const db = await getDb();
  const [row] = await db.select().from(t.settings).where(eq(t.settings.key, "onboarding"));
  return readOnboardingSettings(row?.value);
});

export const newToken = () => randomBytes(24).toString("base64url");

/** Next employee number: one more than the highest ZOI-#### in use. */
export async function nextCode() {
  const db = await getDb();
  const [{ n }] = await db.select({ n: sql<number>`coalesce(max(nullif(regexp_replace(${t.employees.code}, '\\D', '', 'g'), '')::int), 0)` }).from(t.employees);
  return `ZOI-${String(Number(n) + 1).padStart(4, "0")}`;
}

/** Onboarding tasks from the templates for a new joiner, each with an Inbox task for its owner. */
/** Documents the candidate already gave in preboarding close the matching "Upload …" task (matched on the document's first word: PAN, Aadhaar, Bank…). */
export async function startOnboarding(employeeId: number, actor: { id: number; name: string }, preDocs: { name: string; fileId?: number; status: string }[] = []) {
  const have = preDocs.filter((d) => d.fileId && d.status !== "rejected");
  const preDoc = (title: string) => have.find((d) => title.toLowerCase().includes(d.name.split(/[\s(]/)[0].toLowerCase()));
  const db = await getDb();
  const [e] = await db.select().from(t.employees).where(eq(t.employees.id, employeeId));
  if (!e) return 0;
  const [had] = await db.select({ id: t.onboardingTasks.id }).from(t.onboardingTasks).where(eq(t.onboardingTasks.employeeId, e.id)).limit(1);
  if (had) return 0;
  const doj = e.dateOfJoining ?? todayIST();
  const today = todayIST();
  const tpl = await db.select().from(t.onboardingTaskTemplates).where(eq(t.onboardingTaskTemplates.active, 1)).orderBy(asc(t.onboardingTaskTemplates.sort));
  const hasMgr = e.managerId && e.managerId !== e.id;
  for (const [i, x] of tpl.entries()) {
    const owner = x.owner === "manager" && !hasMgr ? "hr" : x.owner;
    const assigneeId = owner === "employee" ? e.id : owner === "manager" ? e.managerId : null;
    const raw = x.stage === "before_joining" ? addDays(doj, -x.days) : x.stage === "after_joining" ? addDays(doj, x.days) : doj;
    const due = raw < today ? today : raw;
    const pre = x.kind === "document" ? preDoc(x.title) : undefined;
    const [task] = await db.insert(t.onboardingTasks).values({ employeeId: e.id, title: x.title, description: x.description, owner, assigneeId, dueDate: due, kind: x.kind, sort: i,
      ...(pre ? { status: "done" as const, fileId: pre.fileId, note: "Collected during preboarding", completedById: actor.id, completedAt: new Date() } : {}) }).returning();
    if (pre) continue;
    await db.insert(t.inboxItems).values({
      kind: "onboarding.task", title: `Onboarding: ${x.title}${owner === "employee" ? "" : ` · ${e.displayName}`}`, body: `${x.description ?? ""} Due ${fD(due)}.`.trim(),
      assigneeId, assigneeRole: assigneeId ? null : "hr", subjectId: e.id, link: owner === "employee" ? "/me/onboarding" : `/org/onboarding/joiners/${e.id}`, dedupeKey: `onbtask:${task.id}`,
    }).onConflictDoNothing();
  }
  await logActivity(`onboarding:${e.id}`, actor, "Onboarding started", `${tpl.length} task(s) assigned · joining ${fD(doj)}`);
  await notify([e.managerId, ...(await hrIds())], { title: `${e.displayName} joins on ${fD(doj)}`, body: `${e.designation ?? "New joiner"}. Onboarding tasks have been assigned.`, link: `/org/onboarding/joiners/${e.id}`, ref: `onboarding:${e.id}` }, actor);
  return tpl.length;
}

/** On the joining day a new joiner's status moves from Onboarding to Active (or Probation, per settings). */
export async function startDueJoiners() {
  const db = await getDb();
  const s = await getOnboardingSettings();
  const due = await db.update(t.employees).set({ status: s.afterJoining, updatedAt: new Date() })
    .where(and(eq(t.employees.status, "onboarding"), lte(t.employees.dateOfJoining, todayIST()))).returning();
  for (const e of due) {
    await logActivity(`onboarding:${e.id}`, null, "Joined", `Status is now ${s.afterJoining}.`);
    await audit({ actorId: null, actorLabel: "System" }, "UPDATE", "employee", e.id, `${e.displayName} joined; status ${s.afterJoining}`);
    await notify([e.id], { title: "Welcome to ZOInvest!", body: s.welcome, link: "/me/onboarding", ref: `onboarding:${e.id}` }, undefined, true);
  }
}

export async function onboardingTasksFor(employeeIds: number[]) {
  if (!employeeIds.length) return [];
  const db = await getDb();
  const who = alias(t.employees, "who");
  return db.select({ task: t.onboardingTasks, assignee: who.displayName }).from(t.onboardingTasks).leftJoin(who, eq(t.onboardingTasks.assigneeId, who.id))
    .where(inArray(t.onboardingTasks.employeeId, employeeIds)).orderBy(asc(t.onboardingTasks.dueDate), asc(t.onboardingTasks.sort));
}

const mgr = alias(t.employees, "mgr");
export async function listCandidates() {
  const db = await getDb();
  return db.select({ c: t.candidates, dept: t.departments.name, loc: t.locations.name, manager: mgr.displayName }).from(t.candidates)
    .leftJoin(t.departments, eq(t.candidates.departmentId, t.departments.id)).leftJoin(t.locations, eq(t.candidates.locationId, t.locations.id))
    .leftJoin(mgr, eq(t.candidates.managerId, mgr.id)).orderBy(sql`${t.candidates.createdAt} desc`);
}
export type CandidateRow = Awaited<ReturnType<typeof listCandidates>>[number];
