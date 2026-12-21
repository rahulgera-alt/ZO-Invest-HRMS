import "server-only";
import { and, desc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import type { Viewer } from "@/lib/auth/current";
import { listInbox } from "@/lib/inbox";
import { myNotifications } from "@/lib/notify";
import { missingDays } from "@/lib/attendance";
import { getHolidays } from "@/lib/settings";
import { REQUEST_KIND_NAME } from "@/lib/att-constants";
import { addDays, todayIST } from "@/lib/dates";
import { fD, fDlong } from "@/lib/fmt";

export type Notice = { id: string; at: string; text: string; sub: string; href: string; kind: "task" | "ok" | "bad" | "info"; unread?: boolean };

/**
 * The bell: approvals waiting for you, decisions on your own requests (last 30 days) and holidays in the next week.
 * Built from data that already exists, so nothing extra has to be stored; "read" is remembered in the browser.
 */
export async function notificationsFor(v: Viewer): Promise<Notice[]> {
  const db = await getDb();
  const since = new Date(Date.now() - 30 * 86400000);
  const by = alias(t.employees, "by");
  const today = todayIST();
  const [tasks, missing, leaves, atts, hol, stored] = await Promise.all([
    listInbox(v, "pending"),
    missingDays(v.id),
    db.select({ r: t.leaveRequests, type: t.leaveTypes.name, by: by.displayName }).from(t.leaveRequests)
      .innerJoin(t.leaveTypes, eq(t.leaveRequests.leaveTypeId, t.leaveTypes.id)).leftJoin(by, eq(t.leaveRequests.decidedById, by.id))
      .where(and(eq(t.leaveRequests.employeeId, v.id), inArray(t.leaveRequests.status, ["approved", "rejected"]), isNotNull(t.leaveRequests.decidedAt), gte(t.leaveRequests.decidedAt, since)))
      .orderBy(desc(t.leaveRequests.decidedAt)).limit(10),
    db.select({ r: t.attendanceRequests, by: by.displayName }).from(t.attendanceRequests).leftJoin(by, eq(t.attendanceRequests.decidedById, by.id))
      .where(and(eq(t.attendanceRequests.employeeId, v.id), inArray(t.attendanceRequests.status, ["approved", "rejected"]), isNotNull(t.attendanceRequests.decidedAt), gte(t.attendanceRequests.decidedAt, since)))
      .orderBy(desc(t.attendanceRequests.decidedAt)).limit(10),
    getHolidays(),
    myNotifications(v.id, 50),
  ]);
  const out: Notice[] = [];
  for (const it of tasks.slice(0, 10)) {
    out.push({ id: `task-${it.id}`, at: it.createdAt.toISOString(), text: it.title, sub: it.subjectName ? `Waiting for your action · ${it.subjectName}` : "Waiting for your action", href: `/inbox?id=${it.id}`, kind: "task" });
  }
  if (missing.length) {
    const n = missing.length;
    out.push({ id: `missing-${missing[0].date}`, at: `${addDays(missing[0].date, 1)}T03:30:00.000Z`, text: n === 1 ? `No time entries on ${fD(missing[0].date)}` : `${n} days have no time entries`, sub: "Update your attendance from the Inbox", href: "/inbox", kind: "task" });
  }
  for (const x of leaves) {
    const ok = x.r.status === "approved";
    const when = x.r.fromDate === x.r.toDate ? fD(x.r.fromDate) : `${fD(x.r.fromDate)} – ${fD(x.r.toDate)}`;
    out.push({ id: `leave-${x.r.id}-${x.r.status}`, at: x.r.decidedAt!.toISOString(), text: `Your ${x.type} (${when}) was ${ok ? "approved" : "rejected"}`, sub: `${x.by ? `by ${x.by}` : ""}${x.r.decisionNote ? ` · “${x.r.decisionNote}”` : ""}`, href: "/me/leave", kind: ok ? "ok" : "bad" });
  }
  for (const x of atts) {
    const ok = x.r.status === "approved";
    out.push({ id: `att-${x.r.id}-${x.r.status}`, at: x.r.decidedAt!.toISOString(), text: `Your ${REQUEST_KIND_NAME[x.r.kind].toLowerCase()} for ${fD(x.r.fromDate)} was ${ok ? "approved" : "rejected"}`, sub: `${x.by ? `by ${x.by}` : ""}${x.r.decisionNote ? ` · “${x.r.decisionNote}”` : ""}`, href: "/me/attendance", kind: ok ? "ok" : "bad" });
  }
  for (const h of hol.list.filter((h) => h.date >= today && h.date <= addDays(today, 7))) {
    out.push({ id: `hol-${h.id}`, at: `${addDays(h.date, -7)}T03:30:00.000Z`, text: `Holiday: ${h.name}`, sub: fDlong(h.date), href: "/me/leave", kind: "info" });
  }
  for (const n of stored) {
    out.push({ id: `n-${n.id}`, at: n.createdAt.toISOString(), text: n.title, sub: n.body ?? "", href: n.link ?? "/inbox?tab=notifications", kind: /reject|not accepted|cancel|withdrew/i.test(n.title) ? "bad" : /accepted|settled|done/i.test(n.title) ? "ok" : "info", unread: !n.readAt });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
