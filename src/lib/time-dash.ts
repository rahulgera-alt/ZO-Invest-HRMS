import "server-only";
import { and, asc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { buildDays, type DayRow } from "@/lib/attendance";
import { leaveBalances } from "@/lib/leave";
import { getSettings } from "@/lib/settings";
import { addDays, secs, todayIST } from "@/lib/dates";

/** Admin "Time Attend" dashboards (Keka-style). Every number is derived from the same day rows the Me pages use. */

export type Filters = { dept?: number; loc?: number };
export type Person = { id: number; name: string; code: string; dept: string; loc: string };

export async function filterOptions() {
  const db = await getDb();
  const [depts, locs] = await Promise.all([
    db.select({ id: t.departments.id, name: t.departments.name }).from(t.departments).orderBy(asc(t.departments.name)),
    db.select({ id: t.locations.id, name: t.locations.name }).from(t.locations).orderBy(asc(t.locations.name)),
  ]);
  return { depts, locs };
}

export async function people(f: Filters): Promise<Person[]> {
  const db = await getDb();
  const conds = [ne(t.employees.status, "exited")];
  if (f.dept) conds.push(eq(t.employees.departmentId, f.dept));
  if (f.loc) conds.push(eq(t.employees.locationId, f.loc));
  const rows = await db.select({ id: t.employees.id, name: t.employees.displayName, code: t.employees.code, dept: t.departments.name, loc: t.locations.name })
    .from(t.employees).leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id)).leftJoin(t.locations, eq(t.employees.locationId, t.locations.id))
    .where(and(...conds)).orderBy(asc(t.employees.displayName));
  return rows.map((r) => ({ ...r, code: r.code ?? "", dept: r.dept ?? "—", loc: r.loc ?? "—" }));
}

/** Day rows per person for a date range (oldest first). */
export async function daysFor(ps: Person[], from: string, to: string) {
  const out = new Map<number, DayRow[]>();
  await Promise.all(ps.map(async (p) => out.set(p.id, (await buildDays(p.id, from, to)).sort((a, b) => a.date.localeCompare(b.date)))));
  return out;
}

export const WORKED = new Set(["present", "wfh", "on_duty"]);
const isWorkingDay = (r: DayRow) => !["holiday", "woff", "none"].includes(r.kind) && !(r.isToday && r.kind === "today");

export function shiftMinutes(s: { shiftStart: string; shiftEnd: string }) {
  return Math.round(((secs(s.shiftEnd) ?? 0) - (secs(s.shiftStart) ?? 0)) / 60);
}

/** Range defaults to the last 7 days ending today; inputs are validated YYYY-MM-DD. */
export function range(from?: string, to?: string, maxDays = 92) {
  const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const today = todayIST();
  let end = ok(to) ? to! : today;
  if (end > today) end = today;
  let start = ok(from) ? from! : addDays(end, -6);
  if (start > end) start = end;
  if (addDays(start, maxDays) < end) start = addDays(end, -maxDays); // keep it quick
  return { from: start, to: end };
}

export function daysBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Attendance stats for a range, plus the same stats for the equal period before it (for the change arrows). */
export async function attendancePeriod(ps: Person[], from: string, to: string) {
  const settings = await getSettings();
  const shift = shiftMinutes(settings);
  const calc = (days: Map<number, DayRow[]>) => {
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

/** Per-day arrival buckets for the stacked chart. */
export function arrivals(ps: Person[], days: Map<number, DayRow[]>, dates: string[]) {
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

/** Today's buckets with the names behind each number (for "View Employees"). */
export function todayBuckets(ps: Person[], days: Map<number, DayRow[]>, today: string) {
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

/** Leave taken per person per type in a range: approved/recorded requests plus "Leave" days marked on the sheet. */
export async function leaveInRange(ps: Person[], from: string, to: string, days: Map<number, DayRow[]>) {
  const db = await getDb();
  const ids = ps.map((p) => p.id);
  const types = await db.select().from(t.leaveTypes).orderBy(asc(t.leaveTypes.sort));
  const reqs = ids.length ? await db.select().from(t.leaveRequests)
    .where(and(inArray(t.leaveRequests.employeeId, ids), inArray(t.leaveRequests.status, ["recorded", "approved"]), lte(t.leaveRequests.fromDate, to), gte(t.leaveRequests.toDate, from))) : [];
  const earned = types.find((x) => x.deductsAbsence) ?? types[0];
  /** entries: one per person-day on leave, with the type and portion (1 or 0.5). */
  const entries: { emp: number; date: string; typeId: number; portion: number; backdated: boolean }[] = [];
  const covered = new Set<string>();
  for (const r of reqs) for (const d of r.dates) {
    if (d.date < from || d.date > to) continue;
    const portion = d.portion ?? 1;
    const created = r.createdAt.toISOString().slice(0, 10);
    entries.push({ emp: r.employeeId, date: d.date, typeId: r.leaveTypeId, portion, backdated: created > d.date && !r.legacyId });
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
