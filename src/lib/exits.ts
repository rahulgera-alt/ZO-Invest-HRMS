import "server-only";
import { fD } from "@/lib/fmt";
import { cache } from "react";
import { and, asc, desc, eq, inArray, like, lt, ne, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import { getHolidays, getSettings } from "@/lib/settings";
import { addDays, dowOf, todayIST } from "@/lib/dates";
import { readExitSettings, type ExitSettings } from "@/lib/exit-rules";
import { audit } from "@/lib/audit";
import { hrIds, logActivity, notify } from "@/lib/notify";

export const getExitSettings = cache(async (): Promise<ExitSettings> => {
  const db = await getDb();
  const [row] = await db.select().from(t.settings).where(eq(t.settings.key, "exit"));
  return readExitSettings(row?.value);
});

/** Last working day from the notice date and period, moved off weekly offs and holidays as the settings say. */
export async function lastWorkingDay(noticeDate: string, days: number, s: ExitSettings) {
  const [att, hol] = await Promise.all([getSettings(), getHolidays()]);
  let d = days <= 0 ? noticeDate : addDays(noticeDate, s.countNoticeDay ? days - 1 : days);
  const off = (x: string) => att.weeklyOffs.includes(dowOf(x)) || hol.set.has(x);
  for (let i = 0; i < 31 && s.lwdOnOff !== "keep" && off(d); i++) d = addDays(d, s.lwdOnOff === "before" ? -1 : 1);
  return d;
}

/** Working days after `d` (for the 2-working-day full and final deadline). */
export async function workingDaysAfter(d: string, n: number) {
  const [att, hol] = await Promise.all([getSettings(), getHolidays()]);
  let x = d, left = n;
  while (left > 0) { x = addDays(x, 1); if (!att.weeklyOffs.includes(dowOf(x)) && !hol.set.has(x)) left--; }
  return x;
}

const emp = alias(t.employees, "emp");
const req = alias(t.employees, "req");
const mgr = alias(t.employees, "mgr");

export async function listExits(where?: SQL) {
  const db = await getDb();
  return db.select({
    x: t.exits, name: emp.displayName, code: emp.code, title: emp.designation, managerId: emp.managerId, manager: mgr.displayName,
    deptId: emp.departmentId, dept: t.departments.name, locId: emp.locationId, loc: t.locations.name, doj: emp.dateOfJoining, by: req.displayName,
  }).from(t.exits)
    .innerJoin(emp, eq(t.exits.employeeId, emp.id))
    .leftJoin(req, eq(t.exits.requestedById, req.id))
    .leftJoin(mgr, eq(emp.managerId, mgr.id))
    .leftJoin(t.departments, eq(emp.departmentId, t.departments.id))
    .leftJoin(t.locations, eq(emp.locationId, t.locations.id))
    .where(where).orderBy(desc(t.exits.createdAt));
}
export type ExitRow = Awaited<ReturnType<typeof listExits>>[number];

/** The person's open exit (under review or in progress), if any. */
export async function openExitFor(employeeId: number) {
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(and(eq(t.exits.employeeId, employeeId), inArray(t.exits.status, ["under_review", "in_progress"]))).orderBy(desc(t.exits.createdAt)).limit(1);
  return x ?? null;
}

export async function latestExitFor(employeeId: number) {
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.employeeId, employeeId)).orderBy(desc(t.exits.createdAt)).limit(1);
  return x ?? null;
}

export async function tasksFor(exitIds: number[]) {
  if (!exitIds.length) return [];
  const db = await getDb();
  const who = alias(t.employees, "who");
  return db.select({ task: t.exitTasks, assignee: who.displayName }).from(t.exitTasks).leftJoin(who, eq(t.exitTasks.assigneeId, who.id))
    .where(inArray(t.exitTasks.exitId, exitIds)).orderBy(asc(t.exitTasks.dueDate), asc(t.exitTasks.sort));
}

/** Closes the exit's open Inbox items (reviews, tasks, survey) when it ends. */
export async function closeExitInbox(exitId: number, byId: number | null, note: string) {
  const db = await getDb();
  const ids = (await db.select({ id: t.exitTasks.id }).from(t.exitTasks).where(eq(t.exitTasks.exitId, exitId))).map((x) => `exittask:${x.id}`);
  await db.update(t.inboxItems).set({ status: "done", closedAt: new Date(), closedById: byId, closeNote: note })
    .where(and(eq(t.inboxItems.status, "pending"), or(like(t.inboxItems.dedupeKey, `exitreview:${exitId}:%`), eq(t.inboxItems.dedupeKey, `exitsurvey:${exitId}`), ...(ids.length ? [inArray(t.inboxItems.dedupeKey, ids)] : []))));
}

/**
 * After the last working day: the exit becomes Exited and the person loses access.
 * Runs whenever an Org page or the Inbox loads, so nothing has to be scheduled.
 */
export async function closeDueExits() {
  const db = await getDb();
  const today = todayIST();
  const due = await db.select().from(t.exits).where(and(eq(t.exits.status, "in_progress"), lt(t.exits.lastWorkingDay, today)));
  for (const x of due) {
    const [done] = await db.update(t.exits).set({ status: "exited", closedAt: new Date(), closeNote: "Last working day passed" })
      .where(and(eq(t.exits.id, x.id), eq(t.exits.status, "in_progress"))).returning();
    if (!done) continue; // someone else closed it at the same moment
    const [e] = await db.update(t.employees).set({ status: "exited", exitDate: x.lastWorkingDay, updatedAt: new Date() }).where(eq(t.employees.id, x.employeeId)).returning();
    await db.update(t.inboxItems).set({ status: "dismissed", closedAt: new Date(), closeNote: "Employee has exited" })
      .where(and(eq(t.inboxItems.status, "pending"), eq(t.inboxItems.subjectId, x.employeeId), ne(t.inboxItems.kind, "exit.task")));
    await logActivity(`exit:${x.id}`, null, "Exited", `Last working day ${fD(x.lastWorkingDay)} has passed. HRMS access ended.`);
    await audit({ actorId: null, actorLabel: "System" }, "EXIT_COMPLETED", "employee", x.employeeId, `${e?.displayName ?? "Employee"} exited (last working day ${x.lastWorkingDay})`);
    const fnfBy = await workingDaysAfter(x.lastWorkingDay, 2);
    await notify([...(await hrIds()), e?.managerId], {
      title: `${e?.displayName} has exited`, body: `Last working day was ${fD(x.lastWorkingDay)}. Full and final settlement is due by ${fD(fnfBy)}.`, link: `/org/exits/${x.id}`, ref: `exit:${x.id}`,
    });
  }
}

/** Monthly resigned vs retained counts for the Summary chart. */
export async function exitCounts(fromMonth: string) {
  const db = await getDb();
  const rows = await db.select({ type: t.exits.type, status: t.exits.status, created: t.exits.createdAt, reviewedAt: t.exits.reviewedAt, closedAt: t.exits.closedAt }).from(t.exits);
  const ym = (d: Date | null) => (d ? d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7) : "");
  return rows.filter((r) => ym(r.created) >= fromMonth).map((r) => ({ ...r, month: ym(r.created), endMonth: ym(r.reviewedAt ?? r.closedAt ?? r.created) }));
}
