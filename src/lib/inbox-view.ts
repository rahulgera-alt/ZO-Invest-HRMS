import "server-only";
import { empMap, getCoreState, getInboxState, getLifecycleState, getTimeLeaveState } from "@/lib/api-store";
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
  key: string; group: Group; who: string; whoId: string | null; title: string; sub: string; at: Date;
  item?: Row; missing?: DayRow; ref: string | null;
};

export async function refOf(it: { id: string; dedupeKey: string | null; link: string | null }) {
  const k = it.dedupeKey ?? "";
  let m = /^(leave|attreq):([^:]+)$/.exec(k);
  if (m) return `${m[1]}:${m[2]}`;
  m = /^requisition:([^:]+)$/.exec(k);
  if (m) return `requisition:${m[1]}`;
  m = /^feedback:([^:]+):/.exec(k);
  if (m) {
    const { interviews } = await getLifecycleState();
    const x = interviews.find((i) => i.id === m![1]);
    if (x) return `application:${x.applicationId}`;
  }
  m = /^exit(?:review|survey):([^:]+)/.exec(k);
  if (m) return `exit:${m[1]}`;
  m = /^exittask:([^:]+)$/.exec(k);
  if (m) {
    const { exitTasks } = await getLifecycleState();
    const x = exitTasks.find((t) => t.id === m![1]);
    if (x) return `exit:${x.exitId}`;
  }
  m = /^onbtask:([^:]+)$/.exec(k);
  if (m) {
    const { onboardingTasks } = await getLifecycleState();
    const x = onboardingTasks.find((t) => t.id === m![1]);
    if (x) return `onboarding:${x.employeeId}`;
  }
  return `inbox:${it.id}`;
}

export async function onbTaskOf(key: string | null) {
  const m = /^onbtask:([^:]+)$/.exec(key ?? "");
  if (!m) return null;
  const { onboardingTasks } = await getLifecycleState();
  return onboardingTasks.find((x) => x.id === m[1]) ?? null;
}

export async function inboxEntries(v: Viewer, status: "pending" | "closed", opts: { withMissing: boolean; only?: Group[] }) {
  const [rows, missing] = await Promise.all([listInbox(v, status), opts.withMissing && status === "pending" ? missingDays(v.id) : Promise.resolve([] as DayRow[])]);
  const out: Entry[] = [];
  for (const it of rows) {
    out.push({ key: `t${it.id}`, group: groupOf(it.kind), who: it.subjectName ?? "HRMS", whoId: it.subjectId, title: it.title, sub: it.body ?? "", at: it.createdAt, item: it, ref: await refOf(it) });
  }
  for (const d of missing) {
    out.push({ key: `d${d.date}`, group: "timesheet", who: v.name, whoId: v.id, title: "No time entries logged", sub: d.date, at: new Date(`${d.date}T18:30:00.000Z`), missing: d, ref: null });
  }
  return opts.only ? out.filter((e) => opts.only!.includes(e.group)) : out;
}

export async function activityLog(e: Entry, hideComments = false): Promise<LogLine[]> {
  const [{ employees }, tl] = await Promise.all([getCoreState(), getTimeLeaveState()]);
  const em = empMap(employees);
  const ltMap = new Map(tl.leaveTypes.map((x) => [x.id, x]));
  const lines: LogLine[] = [];
  const m = /^(leave|attreq|exit|onboarding|inbox):([^:]+)$/.exec(e.ref ?? "");
  if (m?.[1] === "leave") {
    const r = tl.leaveRequests.find((x) => x.id === m[2]);
    if (r) {
      const name = em.get(r.employeeId)?.displayName ?? "Employee";
      lines.push({ at: r.createdAt, who: name, what: `Requested ${ltMap.get(r.leaveTypeId)?.name ?? "Leave"}`, note: r.note });
      if (r.decidedAt) lines.push({ at: r.decidedAt, who: r.decidedById ? em.get(r.decidedById)?.displayName ?? "System" : "System", what: r.status === "approved" ? "Approved" : r.status === "rejected" ? "Rejected" : "Cancelled", note: r.decisionNote });
      else if (r.status === "cancelled") lines.push({ at: r.createdAt, who: name, what: "Cancelled" });
    }
  } else if (m?.[1] === "attreq") {
    const r = tl.attendanceRequests.find((x) => x.id === m[2]);
    if (r) {
      const name = em.get(r.employeeId)?.displayName ?? "Employee";
      lines.push({ at: r.createdAt, who: name, what: `Requested ${REQUEST_KIND_NAME[r.kind].toLowerCase()}`, note: r.reason });
      if (r.decidedAt) lines.push({ at: r.decidedAt, who: r.decidedById ? em.get(r.decidedById)?.displayName ?? r.decidedById : "System", what: r.status === "approved" ? "Approved" : r.status === "rejected" ? "Rejected" : "Cancelled", note: r.decisionNote });
    }
  } else if (e.item && m?.[1] !== "exit") {
    lines.push({ at: e.item.createdAt, who: "System", what: "Task created", note: null });
  }
  if (e.ref) for (const a of await activityFor([e.ref])) if (!(hideComments && a.action === "Commented")) lines.push({ at: a.at, who: a.actorLabel, what: a.action, note: a.note });
  if (e.item?.closedAt && m?.[1] !== "leave" && m?.[1] !== "attreq") lines.push({ at: e.item.closedAt, who: e.item.closedBy ?? "System", what: e.item.status === "dismissed" ? "Dismissed" : "Closed", note: e.item.closeNote });
  return lines.sort((a, b) => a.at.getTime() - b.at.getTime());
}

export async function exitForRef(ref: string | null) {
  const m = /^exit:([^:]+)$/.exec(ref ?? "");
  if (!m) return null;
  const { exits } = await getLifecycleState();
  return exits.find((x) => x.id === m[1]) ?? null;
}

export async function exitTaskOf(key: string | null) {
  const m = /^exittask:([^:]+)$/.exec(key ?? "");
  if (!m) return null;
  const { exitTasks } = await getLifecycleState();
  return exitTasks.find((x) => x.id === m[1]) ?? null;
}

export async function templates() {
  const { exitTaskTemplates } = await getLifecycleState();
  return exitTaskTemplates.filter((t) => t.active).sort((a, b) => a.sort - b.sort);
}
export { getInboxState };
