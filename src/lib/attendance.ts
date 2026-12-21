import "server-only";
import { cache } from "react";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { getDb, t } from "@/db";
import { getSettings, getHolidays } from "@/lib/settings";
import { addDays, DOW, dowOf, secs, todayIST } from "@/lib/dates";

export type DayKind = "present" | "wfh" | "on_duty" | "leave" | "absent" | "holiday" | "woff" | "today" | "none";

export type DayRow = {
  date: string;
  dow: string;
  kind: DayKind;
  remark: string;
  note: string;
  firstIn: string | null;
  lastOut: string | null;
  punches: [string, "IN" | "OUT", string][];
  holiday: string;
  isToday: boolean;
  isOff: boolean;
  grossMin: number | null;
  effMin: number | null;
  breakMin: number | null;
  lateMin: number | null;
  /** [startMin, endMin] since midnight, for the timeline bar. */
  segments: [number, number][];
  /** Missing IN / OUT punch. */
  incomplete: boolean;
  source: string;
  locked: boolean;
  leave: { id: number; type: string; code: string; status: string; portion: number; half: string; off: string } | null;
  requests: { id: number; kind: t.AttendanceRequestKind; status: string; payload: Record<string, string | number> }[];
};

function segmentsOf(p: [string, "IN" | "OUT", string][]) {
  const segs: [number, number][] = [];
  let open: number | null = null;
  for (const [time, io] of [...p].sort((a, b) => a[0].localeCompare(b[0]))) {
    const s = secs(time)!;
    if (io === "IN") { if (open === null) open = s; }
    else if (open !== null) { if (s > open) segs.push([open, s]); open = null; }
  }
  return segs;
}

/**
 * Attendance log for one employee, newest first. Status per day is derived, in this order:
 * leave remark / leave request → weekly off → holiday → punches (present) → WFH / On duty → absent → today → nothing.
 */
export async function buildDays(employeeId: number, start: string, end: string): Promise<DayRow[]> {
  if (!start || !end || start > end) return [];
  const db = await getDb();
  const [settings, hol] = await Promise.all([getSettings(), getHolidays()]);
  const [rows, leaves, reqs] = await Promise.all([
    db.select().from(t.attendanceDays).where(and(eq(t.attendanceDays.employeeId, employeeId), gte(t.attendanceDays.date, start), lte(t.attendanceDays.date, end))),
    db.select({ r: t.leaveRequests, type: t.leaveTypes.name, code: t.leaveTypes.code }).from(t.leaveRequests)
      .innerJoin(t.leaveTypes, eq(t.leaveRequests.leaveTypeId, t.leaveTypes.id))
      .where(and(eq(t.leaveRequests.employeeId, employeeId), inArray(t.leaveRequests.status, ["recorded", "approved", "pending"]), lte(t.leaveRequests.fromDate, end), gte(t.leaveRequests.toDate, start))),
    db.select().from(t.attendanceRequests)
      .where(and(eq(t.attendanceRequests.employeeId, employeeId), inArray(t.attendanceRequests.status, ["pending", "approved"]), lte(t.attendanceRequests.fromDate, end), gte(t.attendanceRequests.toDate, start))),
  ]);
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const leaveMap = new Map<string, DayRow["leave"]>();
  for (const { r, type, code } of leaves) {
    for (const d of r.dates) {
      if (d.portion > 0 || d.off) leaveMap.set(d.date, { id: r.id, type, code, status: r.status, portion: d.portion, half: d.half, off: d.off });
    }
  }
  const shiftStart = secs(settings.shiftStart)! + settings.graceMinutes * 60;
  const today = todayIST();
  const out: DayRow[] = [];

  for (let d = end; d >= start; d = addDays(d, -1)) {
    const r = byDate.get(d);
    const dow = dowOf(d);
    const remark = r?.remark?.trim() ?? "";
    const rem = remark.toLowerCase();
    const firstIn = r?.firstIn ?? null, lastOut = r?.lastOut ?? null;
    const punches = r?.punches ?? [];
    const inS = secs(firstIn), outS = secs(lastOut);
    const grossMin = inS != null && outS != null && outS > inS ? Math.round((outS - inS) / 60) : null;
    const segs = segmentsOf(punches);
    let effMin: number | null = null, breakMin: number | null = null;
    let segments: [number, number][] = [];
    if (segs.length && grossMin) {
      segments = segs.map(([a, b]) => [Math.round(a / 60), Math.round(b / 60)]);
      effMin = Math.min(grossMin, Math.round(segs.reduce((s, [a, b]) => s + b - a, 0) / 60));
      breakMin = Math.max(0, grossMin - effMin);
    } else if (grossMin) {
      segments = [[Math.round(inS! / 60), Math.round(outS! / 60)]];
      effMin = grossMin;
    }
    const dayReqs = reqs.filter((q) => q.fromDate <= d && q.toDate >= d)
      .map((q) => ({ id: q.id, kind: q.kind, status: q.status, payload: q.payload }));
    const partialOk = dayReqs.some((q) => q.kind === "partial_day" && q.status === "approved");
    const lateMin = inS != null && !partialOk ? Math.max(0, Math.round((inS - shiftStart) / 60)) : null;
    const lv = leaveMap.get(d) ?? null;
    const hasTime = !!(firstIn || lastOut);
    const isWoff = settings.weeklyOffs.includes(dow);
    const holiday = hol.byDate.get(d) ?? "";

    let kind: DayKind;
    if (/bereavement/.test(rem) || (/leave/.test(rem) && (!/half/.test(rem) || !hasTime))) kind = "leave";
    else if (lv && lv.status !== "pending" && lv.portion >= 1 && !hasTime) kind = "leave";
    else if (lv && lv.status !== "pending" && lv.off) kind = "leave"; // sandwiched weekly off / holiday
    else if (isWoff && !hasTime) kind = "woff";
    else if (holiday && !hasTime) kind = "holiday";
    else if (hasTime || /present|missing/.test(rem)) kind = "present";
    else if (/wfh|work from home/.test(rem)) kind = "wfh";
    else if (/on duty|\bod\b/.test(rem)) kind = "on_duty";
    else if (/absent/.test(rem)) kind = "absent";
    else if (/holiday/.test(rem)) kind = "holiday";
    else if (d === today) kind = "today";
    else kind = "none";

    out.push({
      date: d, dow: DOW[dow], kind, remark, note: r?.note ?? "", firstIn, lastOut, punches, holiday,
      isToday: d === today, isOff: isWoff || !!holiday, grossMin, effMin, breakMin, lateMin, segments,
      incomplete: hasTime && !(firstIn && lastOut) && d !== today,
      source: r?.source ?? "", locked: !!r?.locked, leave: lv, requests: dayReqs,
    });
  }
  return out;
}

/**
 * Past working days with no time entries, newest first: each one is a task in the employee's Inbox.
 * Worked out from attendance every time, so a task goes away by itself once the day is regularized, marked or covered by leave.
 * Days with a request waiting for the manager are left out (it's the manager's turn), and come back if it is rejected.
 */
export const missingDays = cache(async (employeeId: number): Promise<DayRow[]> => {
  const db = await getDb();
  const [e] = await db.select({ doj: t.employees.dateOfJoining, status: t.employees.status }).from(t.employees).where(eq(t.employees.id, employeeId));
  if (!e?.doj || e.status === "exited") return []; // without a joining date we can't tell which days they should have worked
  const today = todayIST(), year = addDays(today, -365);
  const rows = await buildDays(employeeId, e.doj > year ? e.doj : year, addDays(today, -1));
  return rows.filter((d) => d.kind === "none" && d.leave?.status !== "pending" && !d.requests.some((r) => r.status === "pending"));
});

export function monthStats(rows: DayRow[]) {
  const s = { present: 0, wfh: 0, on_duty: 0, leave: 0, absent: 0, late: 0, onTime: 0, avgInSec: null as number | null, avgEffMin: null as number | null, avgGrossMin: null as number | null };
  let inSum = 0, inN = 0, gSum = 0, gN = 0, eSum = 0, eN = 0;
  for (const r of rows) {
    if (r.kind in s && typeof (s as Record<string, unknown>)[r.kind] === "number") (s as Record<string, number>)[r.kind]++;
    if (r.firstIn) { inSum += secs(r.firstIn)!; inN++; if (r.lateMin && r.lateMin > 0) s.late++; else s.onTime++; }
    if (r.grossMin) { gSum += r.grossMin; gN++; }
    if (r.effMin) { eSum += r.effMin; eN++; }
  }
  if (inN) s.avgInSec = Math.round(inSum / inN);
  if (gN) s.avgGrossMin = Math.round(gSum / gN);
  if (eN) s.avgEffMin = Math.round(eSum / eN);
  return s;
}

/** Today's status for a set of employees (Home, My Team). */
export async function todayStatus(employeeIds: number[]) {
  if (!employeeIds.length) return new Map<number, DayRow>();
  const today = todayIST();
  const out = new Map<number, DayRow>();
  await Promise.all(employeeIds.map(async (id) => {
    const [row] = await buildDays(id, today, today);
    if (row) out.set(id, row);
  }));
  return out;
}

export const KIND_LABEL: Record<DayKind, string> = {
  present: "Present", wfh: "WFH", on_duty: "On duty", leave: "Leave", absent: "Absent",
  holiday: "Holiday", woff: "Weekly off", today: "Not in yet", none: "No record",
};
