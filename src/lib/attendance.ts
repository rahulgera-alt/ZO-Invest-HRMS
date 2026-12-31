import "server-only";
import { cache } from "react";
import { getCoreState, getTimeLeaveState } from "@/lib/api-store";
import type * as T from "@/lib/types";
import { getSettings, getHolidays } from "@/lib/settings";
import { addDays, DOW, dowOf, secs, todayIST } from "@/lib/dates";

export type DayKind = "present" | "wfh" | "on_duty" | "leave" | "absent" | "holiday" | "woff" | "today" | "none";

export type DayRow = {
  date: string; dow: string; kind: DayKind; remark: string; note: string;
  firstIn: string | null; lastOut: string | null; punches: [string, "IN" | "OUT", string][];
  holiday: string; isToday: boolean; isOff: boolean;
  grossMin: number | null; effMin: number | null; breakMin: number | null; lateMin: number | null;
  segments: [number, number][]; incomplete: boolean; source: string; locked: boolean;
  leave: { id: string; type: string; code: string; status: string; portion: number; half: string; off: string } | null;
  requests: { id: string; kind: T.AttendanceRequestKind; status: string; payload: Record<string, string | number> }[];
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

export async function buildDays(employeeId: string, start: string, end: string): Promise<DayRow[]> {
  if (!start || !end || start > end) return [];
  const [settings, hol, tl] = await Promise.all([getSettings(), getHolidays(), getTimeLeaveState()]);
  const ltMap = new Map(tl.leaveTypes.map((x) => [x.id, x]));
  const rows = tl.attendanceDays.filter((r) => r.employeeId === employeeId && r.date >= start && r.date <= end);
  const leaves = tl.leaveRequests
    .filter((r) => r.employeeId === employeeId && ["recorded", "approved", "pending"].includes(r.status) && r.fromDate <= end && r.toDate >= start)
    .map((r) => { const lt = ltMap.get(r.leaveTypeId); return { r, type: lt?.name ?? "Leave", code: lt?.code ?? "LV" }; });
  const reqs = tl.attendanceRequests.filter((r) => r.employeeId === employeeId && ["pending", "approved"].includes(r.status) && r.fromDate <= end && r.toDate >= start);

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
    const dayReqs = reqs.filter((q) => q.fromDate <= d && q.toDate >= d).map((q) => ({ id: q.id, kind: q.kind, status: q.status, payload: q.payload }));
    const partialOk = dayReqs.some((q) => q.kind === "partial_day" && q.status === "approved");
    const lateMin = inS != null && !partialOk ? Math.max(0, Math.round((inS - shiftStart) / 60)) : null;
    const lv = leaveMap.get(d) ?? null;
    const hasTime = !!(firstIn || lastOut);
    const isWoff = settings.weeklyOffs.includes(dow);
    const holiday = hol.byDate.get(d) ?? "";

    let kind: DayKind;
    if (/bereavement/.test(rem) || (/leave/.test(rem) && (!/half/.test(rem) || !hasTime))) kind = "leave";
    else if (lv && lv.status !== "pending" && lv.portion >= 1 && !hasTime) kind = "leave";
    else if (lv && lv.status !== "pending" && lv.off) kind = "leave";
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

export const missingDays = cache(async (employeeId: string): Promise<DayRow[]> => {
  const { employees } = await getCoreState();
  const e = employees.find((x) => x.id === employeeId);
  if (!e?.dateOfJoining || e.status === "exited") return [];
  const today = todayIST(), year = addDays(today, -365);
  const rows = await buildDays(employeeId, e.dateOfJoining > year ? e.dateOfJoining : year, addDays(today, -1));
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

export async function todayStatus(employeeIds: string[]) {
  if (!employeeIds.length) return new Map<string, DayRow>();
  const today = todayIST();
  const out = new Map<string, DayRow>();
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
