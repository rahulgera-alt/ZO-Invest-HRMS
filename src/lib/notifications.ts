import "server-only";
import { empMap, getCoreState, getTimeLeaveState } from "@/lib/api-store";
import type { Viewer } from "@/lib/auth/current";
import { listInbox } from "@/lib/inbox";
import { myNotifications } from "@/lib/notify";
import { missingDays } from "@/lib/attendance";
import { getHolidays } from "@/lib/settings";
import { REQUEST_KIND_NAME } from "@/lib/att-constants";
import { addDays, todayIST } from "@/lib/dates";
import { fD, fDlong } from "@/lib/fmt";

export type Notice = { id: string; at: string; text: string; sub: string; href: string; kind: "task" | "ok" | "bad" | "info"; unread?: boolean };

export async function notificationsFor(v: Viewer): Promise<Notice[]> {
  const since = new Date(Date.now() - 30 * 86400000);
  const today = todayIST();
  const [tasks, missing, tl, core, hol, stored] = await Promise.all([
    listInbox(v, "pending"),
    missingDays(v.id),
    getTimeLeaveState(),
    getCoreState(),
    getHolidays(),
    myNotifications(v.id, 50),
  ]);
  const em = empMap(core.employees);
  const ltMap = new Map(tl.leaveTypes.map((x) => [x.id, x]));
  const leaves = tl.leaveRequests
    .filter((r) => r.employeeId === v.id && ["approved", "rejected"].includes(r.status) && r.decidedAt && r.decidedAt >= since)
    .sort((a, b) => b.decidedAt!.getTime() - a.decidedAt!.getTime()).slice(0, 10);
  const atts = tl.attendanceRequests
    .filter((r) => r.employeeId === v.id && ["approved", "rejected"].includes(r.status) && r.decidedAt && r.decidedAt >= since)
    .sort((a, b) => b.decidedAt!.getTime() - a.decidedAt!.getTime()).slice(0, 10);

  const out: Notice[] = [];
  for (const it of tasks.slice(0, 10)) {
    out.push({ id: `task-${it.id}`, at: it.createdAt.toISOString(), text: it.title, sub: it.subjectName ? `Waiting for your action · ${it.subjectName}` : "Waiting for your action", href: `/inbox?id=${it.id}`, kind: "task" });
  }
  if (missing.length) {
    const n = missing.length;
    out.push({ id: `missing-${missing[0].date}`, at: `${addDays(missing[0].date, 1)}T03:30:00.000Z`, text: n === 1 ? `No time entries on ${fD(missing[0].date)}` : `${n} days have no time entries`, sub: "Update your attendance from the Inbox", href: "/inbox", kind: "task" });
  }
  for (const r of leaves) {
    const ok = r.status === "approved";
    const by = r.decidedById ? em.get(r.decidedById)?.displayName ?? r.decidedById : "";
    const when = r.fromDate === r.toDate ? fD(r.fromDate) : `${fD(r.fromDate)} – ${fD(r.toDate)}`;
    out.push({ id: `leave-${r.id}-${r.status}`, at: r.decidedAt!.toISOString(), text: `Your ${ltMap.get(r.leaveTypeId)?.name ?? "Leave"} (${when}) was ${ok ? "approved" : "rejected"}`, sub: `${by ? `by ${by}` : ""}${r.decisionNote ? ` · “${r.decisionNote}”` : ""}`, href: "/me/leave", kind: ok ? "ok" : "bad" });
  }
  for (const r of atts) {
    const ok = r.status === "approved";
    const by = r.decidedById ? em.get(r.decidedById)?.displayName ?? r.decidedById : "";
    out.push({ id: `att-${r.id}-${r.status}`, at: r.decidedAt!.toISOString(), text: `Your ${REQUEST_KIND_NAME[r.kind].toLowerCase()} for ${fD(r.fromDate)} was ${ok ? "approved" : "rejected"}`, sub: `${by ? `by ${by}` : ""}${r.decisionNote ? ` · “${r.decisionNote}”` : ""}`, href: "/me/attendance", kind: ok ? "ok" : "bad" });
  }
  for (const h of hol.list.filter((h) => h.date >= today && h.date <= addDays(today, 7))) {
    out.push({ id: `hol-${h.id}`, at: `${addDays(h.date, -7)}T03:30:00.000Z`, text: `Holiday: ${h.name}`, sub: fDlong(h.date), href: "/me/leave", kind: "info" });
  }
  for (const n of stored) {
    out.push({ id: `n-${n.id}`, at: n.createdAt.toISOString(), text: n.title, sub: n.body ?? "", href: n.link ?? "/inbox?tab=notifications", kind: /reject|not accepted|cancel|withdrew/i.test(n.title) ? "bad" : /accepted|settled|done/i.test(n.title) ? "ok" : "info", unread: !n.readAt });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
