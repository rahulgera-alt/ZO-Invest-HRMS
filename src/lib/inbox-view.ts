import "server-only";
import { eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import type { Viewer } from "@/lib/auth/current";
import { listInbox } from "@/lib/inbox";
import { missingDays, type DayRow } from "@/lib/attendance";
import { activityFor } from "@/lib/notify";
import { REQUEST_KIND_NAME } from "@/lib/att-constants";

export type Group = "leave" | "attendance" | "timesheet" | "onboarding" | "exit" | "hire" | "people" | "other";
export const GROUPS: Record<Group, string> = {
  leave: "Leave", attendance: "Attendance requests", timesheet: "Missing time entries", onboarding: "Onboarding", exit: "Exits", hire: "Hiring", people: "People", other: "Others",
};
const groupOf = (kind: string): Group => kind.startsWith("leave.") ? "leave" : kind.startsWith("attendance.") ? "attendance" : kind.startsWith("exit.") ? "exit" : kind.startsWith("onboarding.") ? "onboarding" : kind.startsWith("hire.") ? "hire" : kind.startsWith("people.") ? "people" : "other";

type Row = Awaited<ReturnType<typeof listInbox>>[number];
export type LogLine = { at: Date; who: string; what: string; note?: string | null };
export type Entry = {
  key: string; group: Group; who: string; whoId: number | null; title: string; sub: string; at: Date;
  item?: Row; missing?: DayRow; ref: string | null;
};

/** The record an Inbox item is about, as an activity reference ("leave:5", "attreq:3", "exit:2"). */
export async function refOf(it: { id: number; dedupeKey: string | null; link: string | null }) {
  const k = it.dedupeKey ?? "";
  let m = /^(leave|attreq):(\d+)$/.exec(k);
  if (m) return `${m[1]}:${m[2]}`;
  m = /^requisition:(\d+)$/.exec(k);
  if (m) return `requisition:${m[1]}`;
  m = /^feedback:(\d+):\d+$/.exec(k);
  if (m) {
    const db = await getDb();
    const [x] = await db.select({ a: t.interviews.applicationId }).from(t.interviews).where(eq(t.interviews.id, Number(m[1])));
    if (x) return `application:${x.a}`;
  }
  m = /^exit(?:review|survey):(\d+)/.exec(k);
  if (m) return `exit:${m[1]}`;
  m = /^exittask:(\d+)$/.exec(k);
  if (m) {
    const db = await getDb();
    const [x] = await db.select({ exitId: t.exitTasks.exitId }).from(t.exitTasks).where(eq(t.exitTasks.id, Number(m[1])));
    if (x) return `exit:${x.exitId}`;
  }
  m = /^onbtask:(\d+)$/.exec(k);
  if (m) {
    const db = await getDb();
    const [x] = await db.select({ e: t.onboardingTasks.employeeId }).from(t.onboardingTasks).where(eq(t.onboardingTasks.id, Number(m[1])));
    if (x) return `onboarding:${x.e}`;
  }
  return `inbox:${it.id}`;
}

export async function onbTaskOf(key: string | null) {
  const m = /^onbtask:(\d+)$/.exec(key ?? "");
  if (!m) return null;
  const db = await getDb();
  const [x] = await db.select().from(t.onboardingTasks).where(eq(t.onboardingTasks.id, Number(m[1])));
  return x ?? null;
}

/** Everything for the Take Action / Archive lists: Inbox items plus (for Take Action) your days with no time entries. */
export async function inboxEntries(v: Viewer, status: "pending" | "closed", opts: { withMissing: boolean; only?: Group[] }) {
  const [rows, missing] = await Promise.all([listInbox(v, status), opts.withMissing && status === "pending" ? missingDays(v.id) : Promise.resolve([] as DayRow[])]);
  const out: Entry[] = [];
  for (const it of rows) {
    out.push({
      key: `t${it.id}`, group: groupOf(it.kind), who: it.subjectName ?? "HRMS", whoId: it.subjectId, title: it.title,
      sub: it.body ?? "", at: it.createdAt, item: it, ref: await refOf(it),
    });
  }
  for (const d of missing) {
    out.push({ key: `d${d.date}`, group: "timesheet", who: v.name, whoId: v.id, title: "No time entries logged", sub: d.date, at: new Date(`${d.date}T18:30:00.000Z`), missing: d, ref: null });
  }
  return opts.only ? out.filter((e) => opts.only!.includes(e.group)) : out;
}

/** The activity log for one request: how it started, every comment and step, and how it ended. */
/** hideComments: the person leaving doesn't see what the reviewers wrote to each other. */
export async function activityLog(e: Entry, hideComments = false): Promise<LogLine[]> {
  const db = await getDb();
  const lines: LogLine[] = [];
  const m = /^(leave|attreq|exit|onboarding|inbox):(\d+)$/.exec(e.ref ?? "");
  const by = alias(t.employees, "by");
  if (m?.[1] === "leave") {
    const [r] = await db.select({ r: t.leaveRequests, name: t.employees.displayName, type: t.leaveTypes.name, by: by.displayName }).from(t.leaveRequests)
      .innerJoin(t.employees, eq(t.leaveRequests.employeeId, t.employees.id)).innerJoin(t.leaveTypes, eq(t.leaveRequests.leaveTypeId, t.leaveTypes.id))
      .leftJoin(by, eq(t.leaveRequests.decidedById, by.id)).where(eq(t.leaveRequests.id, Number(m[2])));
    if (r) {
      lines.push({ at: r.r.createdAt, who: r.name, what: `Requested ${r.type}`, note: r.r.note });
      if (r.r.decidedAt) lines.push({ at: r.r.decidedAt, who: r.by ?? "System", what: r.r.status === "approved" ? "Approved" : r.r.status === "rejected" ? "Rejected" : "Cancelled", note: r.r.decisionNote });
      else if (r.r.status === "cancelled") lines.push({ at: r.r.createdAt, who: r.name, what: "Cancelled" });
    }
  } else if (m?.[1] === "attreq") {
    const [r] = await db.select({ r: t.attendanceRequests, name: t.employees.displayName, by: by.displayName }).from(t.attendanceRequests)
      .innerJoin(t.employees, eq(t.attendanceRequests.employeeId, t.employees.id)).leftJoin(by, eq(t.attendanceRequests.decidedById, by.id))
      .where(eq(t.attendanceRequests.id, Number(m[2])));
    if (r) {
      lines.push({ at: r.r.createdAt, who: r.name, what: `Requested ${REQUEST_KIND_NAME[r.r.kind].toLowerCase()}`, note: r.r.reason });
      if (r.r.decidedAt) lines.push({ at: r.r.decidedAt, who: r.by ?? "System", what: r.r.status === "approved" ? "Approved" : r.r.status === "rejected" ? "Rejected" : "Cancelled", note: r.r.decisionNote });
    }
  } else if (e.item && m?.[1] !== "exit") {
    lines.push({ at: e.item.createdAt, who: "System", what: "Task created", note: null });
  }
  if (e.ref) for (const a of await activityFor([e.ref])) if (!(hideComments && a.action === "Commented")) lines.push({ at: a.at, who: a.actorLabel, what: a.action, note: a.note });
  if (e.item?.closedAt && m?.[1] !== "leave" && m?.[1] !== "attreq") lines.push({ at: e.item.closedAt, who: e.item.closedBy ?? "System", what: e.item.status === "dismissed" ? "Dismissed" : "Closed", note: e.item.closeNote });
  return lines.sort((a, b) => a.at.getTime() - b.at.getTime());
}

export async function exitForRef(ref: string | null) {
  const m = /^exit:(\d+)$/.exec(ref ?? "");
  if (!m) return null;
  const db = await getDb();
  const [x] = await db.select().from(t.exits).where(eq(t.exits.id, Number(m[1])));
  return x ?? null;
}

export async function exitTaskOf(key: string | null) {
  const m = /^exittask:(\d+)$/.exec(key ?? "");
  if (!m) return null;
  const db = await getDb();
  const [x] = await db.select().from(t.exitTasks).where(eq(t.exitTasks.id, Number(m[1])));
  return x ?? null;
}

export async function templates() {
  const db = await getDb();
  return db.select().from(t.exitTaskTemplates).where(inArray(t.exitTaskTemplates.active, [1])).orderBy(t.exitTaskTemplates.sort);
}
