import "server-only";
import { cache } from "react";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, t } from "@/db";
import { daysInMonth, monthsBetween, todayIST, MONTHS } from "@/lib/dates";
import { remarkDeduction, round2 } from "@/lib/leave-rules";

export type Balance = {
  type: t.LeaveType;
  accrued: number;      // credited so far (incl. adjustments)
  consumed: number;     // recorded/approved leave + absence deductions
  pending: number;      // awaiting approval (held)
  available: number;
  annualQuota: number | null;
  expired: number;
  breakdown: { leaveDays: number; absenceDays: number; adjustments: number };
};

export const leavePlans = cache(async () => {
  const db = await getDb();
  const [plans, rows] = await Promise.all([
    db.select().from(t.leavePlans).orderBy(asc(t.leavePlans.name)),
    db.select({ pt: t.leavePlanTypes, type: t.leaveTypes }).from(t.leavePlanTypes).innerJoin(t.leaveTypes, eq(t.leavePlanTypes.leaveTypeId, t.leaveTypes.id)).orderBy(asc(t.leaveTypes.sort), asc(t.leaveTypes.name)),
  ]);
  return plans.map((p) => ({ ...p, types: rows.filter((r) => r.pt.planId === p.id) }));
});

/** The leave types an employee has, with the rules from their leave plan (or the default plan) applied. */
export const typesFor = cache(async (employeeId: number): Promise<t.LeaveType[]> => {
  const db = await getDb();
  const [[e], plans] = await Promise.all([db.select({ pid: t.employees.leavePlanId }).from(t.employees).where(eq(t.employees.id, employeeId)), leavePlans()]);
  const plan = plans.find((p) => p.id === e?.pid) ?? plans.find((p) => p.isDefault);
  return (plan?.types ?? []).filter((x) => x.pt.configured && x.type.active).map(({ pt, type }) => ({
    ...type, accrual: pt.accrual, quota: pt.quota, deductsAbsence: pt.deductsAbsence, sandwich: pt.sandwich, allowHalfDay: pt.allowHalfDay,
    allowNegative: pt.allowNegative, requiresApproval: pt.requiresApproval,
  }));
});

/** Monthly upfront credit: full quota on the 1st of each month; the joining month is prorated by days remaining. */
function monthlyCredit(doj: string, monthKey: string, perMonth: number) {
  const [y, m] = monthKey.split("-").map(Number);
  if (monthKey === doj.slice(0, 7)) {
    const dim = daysInMonth(y, m);
    return (perMonth * (dim - Number(doj.slice(8, 10)) + 1)) / dim;
  }
  return perMonth;
}

function annualQuota(doj: string | null, year: number, perMonth: number) {
  if (!doj || Number(doj.slice(0, 4)) < year) return round2(perMonth * 12);
  if (Number(doj.slice(0, 4)) > year) return 0;
  const m = Number(doj.slice(5, 7));
  return round2(monthlyCredit(doj, doj.slice(0, 7), perMonth) + perMonth * (12 - m));
}

/**
 * Balances for every leave type in the employee's plan. One source of truth for the leave page, the apply check and reports.
 * With `asOf` (year-end processing) only days up to that date count, so leave booked for the new year is left out.
 */
export async function leaveBalances(employeeId: number, asOf?: string): Promise<Balance[]> {
  const db = await getDb();
  const today = asOf ?? todayIST();
  const year = Number(today.slice(0, 4));
  const [[emp], types, requests, credits, days] = await Promise.all([
    db.select().from(t.employees).where(eq(t.employees.id, employeeId)),
    typesFor(employeeId),
    db.select().from(t.leaveRequests).where(and(eq(t.leaveRequests.employeeId, employeeId), inArray(t.leaveRequests.status, ["recorded", "approved", "pending"]))),
    db.select().from(t.leaveCredits).where(eq(t.leaveCredits.employeeId, employeeId)),
    db.select({ date: t.attendanceDays.date, remark: t.attendanceDays.remark }).from(t.attendanceDays).where(eq(t.attendanceDays.employeeId, employeeId)),
  ]);
  if (!emp) return [];
  const doj = emp.dateOfJoining;
  const coveredByRequest = new Set(requests.filter((r) => r.status !== "pending").flatMap((r) => r.dates.map((d) => d.date)));

  return types.map((type) => {
    const mine = requests.filter((r) => r.leaveTypeId === type.id);
    const counted = (r: t.LeaveRequest) => r.status === "recorded" || r.status === "approved";
    const daysOf = (r: t.LeaveRequest) => (asOf ? r.dates.filter((d) => d.date <= asOf && (type.accrual !== "annual_fixed" || d.date.startsWith(String(year)))).reduce((s, d) => s + d.portion, 0) : Number(r.days));
    const inYear = (r: t.LeaveRequest) => (type.accrual !== "annual_fixed" && type.accrual !== "unlimited") || r.fromDate.slice(0, 4) === String(year);
    const leaveDays = round2(mine.filter((r) => counted(r) && (asOf ? true : inYear(r))).reduce((s, r) => s + daysOf(r), 0));
    const pending = round2(mine.filter((r) => r.status === "pending" && (asOf ? true : inYear(r))).reduce((s, r) => s + daysOf(r), 0));
    // A fixed yearly quota starts fresh each year, so its adjustments count only in their own year.
    const myCredits = credits.filter((c) => c.leaveTypeId === type.id && c.effectiveOn <= today && (type.accrual !== "annual_fixed" || c.effectiveOn.startsWith(String(year))));
    const adjustments = round2(myCredits.filter((c) => !c.expiresOn).reduce((s, c) => s + Number(c.days), 0));

    let accrued = 0, annual: number | null = null, expired = 0;
    if (type.accrual === "monthly_upfront" && doj) {
      const per = Number(type.quota);
      accrued = monthsBetween(doj, today).reduce((s, k) => s + monthlyCredit(doj, k, per), 0);
      annual = annualQuota(doj, year, per);
    } else if (type.accrual === "annual_fixed") {
      accrued = Number(type.quota);
      annual = Number(type.quota);
    } else if (type.accrual === "credits_only") {
      // Comp-offs: each credit expires; consumption uses the oldest valid credit first.
      const pool = myCredits.filter((c) => c.expiresOn).map((c) => ({ left: Number(c.days), from: c.effectiveOn, to: c.expiresOn! })).sort((a, b) => a.from.localeCompare(b.from));
      const used = mine.filter(counted).flatMap((r) => r.dates.filter((d) => d.portion > 0)).sort((a, b) => a.date.localeCompare(b.date));
      for (const u of used) {
        let need = u.portion;
        for (const c of pool) {
          if (need <= 0) break;
          if (c.left <= 0 || u.date < c.from || u.date > c.to) continue;
          const take = Math.min(need, c.left);
          c.left -= take; need -= take;
        }
      }
      accrued = myCredits.filter((c) => c.expiresOn).reduce((s, c) => s + Number(c.days), 0);
      // Unused part of credits whose expiry date has passed.
      expired = round2(pool.filter((c) => c.to < today).reduce((s, c) => s + c.left, 0));
    }

    const absenceDays = type.deductsAbsence
      ? round2(days.filter((d) => !coveredByRequest.has(d.date) && (!asOf || d.date <= asOf) && (!doj || d.date >= doj)).reduce((s, d) => s + remarkDeduction(d.remark), 0))
      : 0;
    accrued = round2(accrued + adjustments);
    const consumed = round2(leaveDays + absenceDays);
    const available = type.accrual === "unlimited" ? Infinity : round2(accrued - consumed - pending - expired);
    return { type, accrued, consumed, pending, available, annualQuota: annual, expired, breakdown: { leaveDays, absenceDays, adjustments } };
  });
}

/** Days deducted per month of the current year: Earned Leave (incl. absences) vs other leave types (for the chart). */
export async function monthlyConsumption(employeeId: number) {
  const db = await getDb();
  const year = todayIST().slice(0, 4);
  const monthly = new Set((await typesFor(employeeId)).filter((x) => x.accrual === "monthly_upfront").map((x) => x.id));
  const rows = await db.select({ r: t.leaveRequests }).from(t.leaveRequests)
    .where(and(eq(t.leaveRequests.employeeId, employeeId), inArray(t.leaveRequests.status, ["recorded", "approved"])));
  const days = await db.select({ date: t.attendanceDays.date, remark: t.attendanceDays.remark }).from(t.attendanceDays).where(eq(t.attendanceDays.employeeId, employeeId));
  const covered = new Set(rows.flatMap(({ r }) => r.dates.map((d) => d.date)));
  return MONTHS.map((label, i) => {
    const key = `${year}-${String(i + 1).padStart(2, "0")}`;
    const sum = (earned: boolean) => rows.filter((x) => monthly.has(x.r.leaveTypeId) === earned)
      .reduce((s, { r }) => s + r.dates.filter((d) => d.date.startsWith(key)).reduce((a, d) => a + d.portion, 0), 0);
    const absence = days.filter((d) => d.date.startsWith(key) && !covered.has(d.date)).reduce((s, d) => s + remarkDeduction(d.remark), 0);
    const earned = round2(sum(true) + absence), other = round2(sum(false));
    return { label, key, earned, other, days: round2(earned + other) };
  });
}

export async function leaveHistory(employeeId: number) {
  const db = await getDb();
  return db.select({ r: t.leaveRequests, type: t.leaveTypes.name, code: t.leaveTypes.code }).from(t.leaveRequests)
    .innerJoin(t.leaveTypes, eq(t.leaveRequests.leaveTypeId, t.leaveTypes.id))
    .where(eq(t.leaveRequests.employeeId, employeeId))
    .orderBy(asc(t.leaveRequests.fromDate));
}

export type LedgerTx = { date: string; change: number; balance: number; reason: string; detail: string };
export type LedgerMonth = { month: string; opening: number; credit: number; used: number; closing: number };

/**
 * Balance history per leave type (Apps Script "View details"): every credit and deduction with a running balance,
 * plus a month-by-month summary. Pending requests are not in the ledger; they only hold the balance.
 */
export async function leaveLedger(employeeId: number) {
  const db = await getDb();
  const today = todayIST();
  const year = today.slice(0, 4);
  const [[emp], types, requests, credits, days] = await Promise.all([
    db.select().from(t.employees).where(eq(t.employees.id, employeeId)),
    typesFor(employeeId),
    db.select().from(t.leaveRequests).where(and(eq(t.leaveRequests.employeeId, employeeId), inArray(t.leaveRequests.status, ["recorded", "approved"]))),
    db.select().from(t.leaveCredits).where(eq(t.leaveCredits.employeeId, employeeId)),
    db.select({ date: t.attendanceDays.date, remark: t.attendanceDays.remark }).from(t.attendanceDays).where(eq(t.attendanceDays.employeeId, employeeId)),
  ]);
  const out: Record<number, { transactions: LedgerTx[]; monthly: LedgerMonth[] }> = {};
  if (!emp) return out;
  const doj = emp.dateOfJoining;
  const covered = new Set(requests.flatMap((r) => r.dates.map((d) => d.date)));
  const range = (a: string, b: string) => (a === b ? fmtDayShort(a) : `${fmtDayShort(a)} – ${fmtDayShort(b)}`);

  for (const type of types) {
    const tx: Omit<LedgerTx, "balance">[] = [];
    if (type.accrual === "monthly_upfront" && doj) {
      const per = Number(type.quota);
      for (const k of monthsBetween(doj, today)) {
        const joining = k === doj.slice(0, 7);
        tx.push({ date: joining ? doj : `${k}-01`, change: round2(monthlyCredit(doj, k, per)), reason: joining ? "Joining month credit (prorated)" : `Monthly credit (${per} upfront)`, detail: "" });
      }
    } else if (type.accrual === "annual_fixed") {
      tx.push({ date: doj && doj > `${year}-01-01` ? doj : `${year}-01-01`, change: Number(type.quota), reason: `Annual quota for ${year}`, detail: "" });
    }
    for (const c of credits.filter((c) => c.leaveTypeId === type.id && c.effectiveOn <= today && (type.accrual !== "annual_fixed" || c.effectiveOn.startsWith(year)))) {
      tx.push({ date: c.effectiveOn, change: Number(c.days), reason: c.expiresOn ? "Comp off credited" : c.source === "opening" ? "Opening balance" : c.source === "year_end" ? "Year-end processing" : Number(c.days) >= 0 ? "Added by HR" : "Deducted by HR", detail: c.reason + (c.expiresOn ? ` · expires ${fmtDayShort(c.expiresOn)}` : "") });
    }
    for (const r of requests.filter((r) => r.leaveTypeId === type.id && ((type.accrual !== "annual_fixed" && type.accrual !== "unlimited") || r.fromDate.startsWith(year)))) {
      tx.push({ date: r.fromDate, change: -Number(r.days), reason: `Leave ${range(r.fromDate, r.toDate)}`, detail: r.note ?? "" });
    }
    if (type.deductsAbsence) {
      for (const d of days) {
        if (covered.has(d.date) || (doj && d.date < doj)) continue;
        const w = remarkDeduction(d.remark);
        if (w) tx.push({ date: d.date, change: -w, reason: `${/absent/i.test(d.remark ?? "") ? "Absent" : "Leave"} on ${fmtDayShort(d.date)}`, detail: `Marked “${d.remark}” in attendance` });
      }
    }
    tx.sort((a, b) => a.date.localeCompare(b.date) || b.change - a.change);
    let bal = 0;
    const transactions = tx.map((x) => { bal = round2(bal + x.change); return { ...x, balance: bal }; });
    const months = new Map<string, LedgerMonth>();
    let open = 0;
    for (const x of transactions) {
      const k = x.date.slice(0, 7);
      let m = months.get(k);
      if (!m) { m = { month: k, opening: open, credit: 0, used: 0, closing: open }; months.set(k, m); }
      if (x.change >= 0) m.credit = round2(m.credit + x.change); else m.used = round2(m.used - x.change);
      m.closing = x.balance;
      open = x.balance;
    }
    out[type.id] = { transactions: transactions.reverse(), monthly: [...months.values()] };
  }
  return out;
}

function fmtDayShort(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${MONTHS[m - 1]} ${y}`;
}
