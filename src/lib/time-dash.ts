import "server-only";
import { deptMap, getCoreState, getTimeLeaveState, locMap } from "@/lib/api-store";
import { buildDays, type DayRow } from "@/lib/attendance";
import { leaveBalances } from "@/lib/leave";
import { getSettings } from "@/lib/settings";
import { addDays, secs, todayIST } from "@/lib/dates";

export type Filters = { dept?: string; loc?: string };
export type Person = { id: string; name: string; code: string; dept: string; loc: string };

export async function filterOptions() {
  const { departments, locations } = await getCoreState();
  return {
    depts: [...departments].sort((a, b) => a.name.localeCompare(b.name)).map((d) => ({ id: d.id, name: d.name })),
    locs: [...locations].sort((a, b) => a.name.localeCompare(b.name)).map((l) => ({ id: l.id, name: l.name })),
  };
}

export async function people(f: Filters): Promise<Person[]> {
  const { employees, departments, locations } = await getCoreState();
  const dm = deptMap(departments), lm = locMap(locations);
  return employees
    .filter((e) => e.status !== "exited" && (!f.dept || e.departmentId === f.dept) && (!f.loc || e.locationId === f.loc))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .map((e) => ({ id: e.id, name: e.displayName, code: e.code ?? "", dept: e.departmentId ? dm.get(e.departmentId)?.name ?? "—" : "—", loc: e.locationId ? lm.get(e.locationId)?.name ?? "—" : "—" }));
}

export async function daysFor(ps: Person[], from: string, to: string) {
  const out = new Map<string, DayRow[]>();
  await Promise.all(ps.map(async (p) => out.set(p.id, (await buildDays(p.id, from, to)).sort((a, b) => a.date.localeCompare(b.date)))));
  return out;
}

export const WORKED = new Set(["present", "wfh", "on_duty"]);
const isWorkingDay = (r: DayRow) => !["holiday", "woff", "none"].includes(r.kind) && !(r.isToday && r.kind === "today");

export function shiftMinutes(s: { shiftStart: string; shiftEnd: string }) {
  return Math.round(((secs(s.shiftEnd) ?? 0) - (secs(s.shiftStart) ?? 0)) / 60);
}

export function range(from?: string, to?: string, maxDays = 92) {
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const today = todayIST();
  let end = ok(to) ? to! : today;
  if (end > today) end = today;
  let start = ok(from) ? from! : addDays(end, -6);
  if (start > end) start = end;
  if (addDays(start, maxDays) < end) start = addDays(end, -maxDays);
  return { from: start, to: end };
}

export function daysBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export async function attendancePeriod(ps: Person[], from: string, to: string) {
  const settings = await getSettings();
  const shift = shiftMinutes(settings);
  const calc = (days: Map<string, DayRow[]>) => {
    let work = 0, worked = 0, hrsSum = 0, hrsN = 0, otSum = 0, otN = 0, missing = 0, late = 0;
    for (const rows of days.values()) for (const r of rows) {
      if (isWorkingDay(r)) { work++; if (WORKED.has(r.kind)) worked++; }
      const mins = r.effMin ?? r.grossMin;
      if (mins) { hrsSum += mins; hrsN++; otSum += Math.max(0, (r.grossMin ?? mins) - shift); otN++; }
      if (r.incomplete && !r.isToday) missing++;
      if (r.lateMin && r.lateMin > 0) late++;
    }
    return { presentPct: work ? (worked / work) * 100 : 0, avgWorkMin: hrsN ? hrsSum / hrsN : 0, avgOtMin: otN ? otSum / otN : 0, discrepancies: missing, late };
  };
  const n = daysBetween(from, to).length;
  const prevTo = addDays(from, -1), prevFrom = addDays(from, -n);
  const [cur, prev] = await Promise.all([daysFor(ps, from, to), daysFor(ps, prevFrom, prevTo)]);
  return { days: cur, now: calc(cur), before: calc(prev), shift };
}

export function arrivals(ps: Person[], days: Map<string, DayRow[]>, dates: string[]) {
  return dates.map((d) => {
    const b = { date: d, onTime: 0, late: 0, wfh: 0, leave: 0, absent: 0, off: 0 };
    for (const p of ps) {
      const r = days.get(p.id)?.find((x) => x.date === d);
      if (!r || r.kind === "none") continue;
      if (r.kind === "holiday" || r.kind === "woff") b.off++;
      else if (r.kind === "leave") b.leave++;
      else if (r.kind === "wfh" || r.kind === "on_duty") b.wfh++;
      else if (r.firstIn) { if (r.lateMin && r.lateMin > 0) b.late++; else b.onTime++; }
      else if (r.kind === "absent") b.absent++;
    }
    return b;
  });
}

export function todayBuckets(ps: Person[], days: Map<string, DayRow[]>, today: string) {
  const names = { onTime: [] as string[], late: [] as string[], notIn: [] as string[], wfh: [] as string[], onDuty: [] as string[], remote: [] as string[], off: [] as string[], leave: [] as string[] };
  for (const p of ps) {
    const r = days.get(p.id)?.find((x) => x.date === today);
    if (!r) { names.notIn.push(p.name); continue; }
    if (r.punches.some((x) => x[2] === "Web" || x[2] === "Remote")) names.remote.push(p.name);
    if (r.kind === "holiday" || r.kind === "woff") names.off.push(p.name);
    else if (r.kind === "leave") names.leave.push(p.name);
    else if (r.kind === "wfh") names.wfh.push(p.name);
    else if (r.kind === "on_duty") names.onDuty.push(p.name);
    else if (r.firstIn) (r.lateMin && r.lateMin > 0 ? names.late : names.onTime).push(p.name);
    else names.notIn.push(p.name);
  }
  return names;
}

export async function leaveInRange(ps: Person[], from: string, to: string, days: Map<string, DayRow[]>) {
  const tl = await getTimeLeaveState();
  const ids = new Set(ps.map((p) => p.id));
  const types = [...tl.leaveTypes].sort((a, b) => a.sort - b.sort);
  const reqs = tl.leaveRequests.filter((r) => ids.has(r.employeeId) && ["recorded", "approved"].includes(r.status) && r.fromDate <= to && r.toDate >= from);
  const earned = types.find((x) => x.deductsAbsence) ?? types[0];
  const entries: { emp: string; date: string; typeId: string; portion: number; backdated: boolean }[] = [];
  const covered = new Set<string>();
  for (const r of reqs) for (const d of r.dates) {
    if (d.date < from || d.date > to) continue;
    const created = r.createdAt.toISOString().slice(0, 10);
    entries.push({ emp: r.employeeId, date: d.date, typeId: r.leaveTypeId, portion: d.portion ?? 1, backdated: created > d.date && !r.legacyId });
    covered.add(`${r.employeeId}|${d.date}`);
  }
  for (const [emp, rows] of days) for (const r of rows) {
    if (r.kind === "leave" && !covered.has(`${emp}|${r.date}`) && r.date >= from && r.date <= to && earned)
      entries.push({ emp, date: r.date, typeId: r.leave ? types.find((x) => x.code === r.leave!.code)?.id ?? earned.id : earned.id, portion: 1, backdated: false });
  }
  return { types, entries };
}

export async function totalBalance(ps: Person[]) {
  let sum = 0;
  for (const p of ps) for (const b of await leaveBalances(p.id)) if (b.type.accrual !== "unlimited" && Number.isFinite(b.available)) sum += b.available;
  return sum;
}
