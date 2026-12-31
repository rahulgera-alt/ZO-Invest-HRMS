import "server-only";
import { cache } from "react";
import { getCoreState, getTimeLeaveState } from "@/lib/api-store";
import type * as T from "@/lib/types";
import { daysInMonth, monthsBetween, todayIST, MONTHS } from "@/lib/dates";
import { remarkDeduction, round2 } from "@/lib/leave-rules";

export type Balance = {
  type: T.LeaveType; accrued: number; consumed: number; pending: number; available: number;
  annualQuota: number | null; expired: number;
  breakdown: { leaveDays: number; absenceDays: number; adjustments: number };
};

export const leavePlans = cache(async () => {
  const { leavePlans: plans, leavePlanTypes, leaveTypes } = await getTimeLeaveState();
  const ltMap = new Map(leaveTypes.map((x) => [x.id, x]));
  return [...plans]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({
      ...p,
      types: leavePlanTypes
        .filter((pt) => pt.planId === p.id && ltMap.has(pt.leaveTypeId))
        .map((pt) => ({ pt, type: ltMap.get(pt.leaveTypeId)! }))
        .sort((a, b) => a.type.sort - b.type.sort || a.type.name.localeCompare(b.type.name)),
    }));
});

export const typesFor = cache(async (employeeId: string): Promise<T.LeaveType[]> => {
  const [{ employees }, plans] = await Promise.all([getCoreState(), leavePlans()]);
  const e = employees.find((x) => x.id === employeeId);
  const plan = plans.find((p) => p.id === e?.leavePlanId) ?? plans.find((p) => p.isDefault);
  return (plan?.types ?? []).filter((x) => x.pt.configured && x.type.active).map(({ pt, type }) => ({
    ...type, accrual: pt.accrual, quota: pt.quota, deductsAbsence: pt.deductsAbsence, sandwich: pt.sandwich,
    allowHalfDay: pt.allowHalfDay, allowNegative: pt.allowNegative, requiresApproval: pt.requiresApproval,
  }));
});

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

export async function leaveBalances(employeeId: string, asOf?: string): Promise<Balance[]> {
  const today = asOf ?? todayIST();
  const year = Number(today.slice(0, 4));
  const [{ employees }, types, tl] = await Promise.all([getCoreState(), typesFor(employeeId), getTimeLeaveState()]);
  const emp = employees.find((e) => e.id === employeeId);
  if (!emp) return [];
  const requests = tl.leaveRequests.filter((r) => r.employeeId === employeeId && ["recorded", "approved", "pending"].includes(r.status));
  const credits = tl.leaveCredits.filter((c) => c.employeeId === employeeId);
  const days = tl.attendanceDays.filter((d) => d.employeeId === employeeId);
  const doj = emp.dateOfJoining;
  const coveredByRequest = new Set(requests.filter((r) => r.status !== "pending").flatMap((r) => r.dates.map((d) => d.date)));

  return types.map((type) => {
    const mine = requests.filter((r) => r.leaveTypeId === type.id);
    const counted = (r: T.LeaveRequest) => r.status === "recorded" || r.status === "approved";
    const daysOf = (r: T.LeaveRequest) => (asOf ? r.dates.filter((d) => d.date <= asOf && (type.accrual !== "annual_fixed" || d.date.startsWith(String(year)))).reduce((s, d) => s + d.portion, 0) : Number(r.days));
    const inYear = (r: T.LeaveRequest) => (type.accrual !== "annual_fixed" && type.accrual !== "unlimited") || r.fromDate.slice(0, 4) === String(year);
    const leaveDays = round2(mine.filter((r) => counted(r) && (asOf ? true : inYear(r))).reduce((s, r) => s + daysOf(r), 0));
    const pending = round2(mine.filter((r) => r.status === "pending" && (asOf ? true : inYear(r))).reduce((s, r) => s + daysOf(r), 0));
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

export async function monthlyConsumption(employeeId: string) {
  const year = todayIST().slice(0, 4);
  const [types, tl] = await Promise.all([typesFor(employeeId), getTimeLeaveState()]);
  const monthly = new Set(types.filter((x) => x.accrual === "monthly_upfront").map((x) => x.id));
  const rows = tl.leaveRequests.filter((r) => r.employeeId === employeeId && ["recorded", "approved"].includes(r.status));
  const days = tl.attendanceDays.filter((d) => d.employeeId === employeeId);
  const covered = new Set(rows.flatMap((r) => r.dates.map((d) => d.date)));
  return MONTHS.map((label, i) => {
    const key = `${year}-${String(i + 1).padStart(2, "0")}`;
    const sum = (earned: boolean) => rows.filter((x) => monthly.has(x.leaveTypeId) === earned)
      .reduce((s, r) => s + r.dates.filter((d) => d.date.startsWith(key)).reduce((a, d) => a + d.portion, 0), 0);
    const absence = days.filter((d) => d.date.startsWith(key) && !covered.has(d.date)).reduce((s, d) => s + remarkDeduction(d.remark), 0);
    const earned = round2(sum(true) + absence), other = round2(sum(false));
    return { label, key, earned, other, days: round2(earned + other) };
  });
}

export async function leaveHistory(employeeId: string) {
  const tl = await getTimeLeaveState();
  const ltMap = new Map(tl.leaveTypes.map((x) => [x.id, x]));
  return tl.leaveRequests
    .filter((r) => r.employeeId === employeeId)
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate))
    .map((r) => { const lt = ltMap.get(r.leaveTypeId); return { r, type: lt?.name ?? "Leave", code: lt?.code ?? "LV" }; });
}

export type LedgerTx = { date: string; change: number; balance: number; reason: string; detail: string };
export type LedgerMonth = { month: string; opening: number; credit: number; used: number; closing: number };

export async function leaveLedger(employeeId: string) {
  const today = todayIST();
  const year = today.slice(0, 4);
  const [{ employees }, types, tl] = await Promise.all([getCoreState(), typesFor(employeeId), getTimeLeaveState()]);
  const emp = employees.find((e) => e.id === employeeId);
  const out: Record<string, { transactions: LedgerTx[]; monthly: LedgerMonth[] }> = {};
  if (!emp) return out;
  const requests = tl.leaveRequests.filter((r) => r.employeeId === employeeId && ["recorded", "approved"].includes(r.status));
  const credits = tl.leaveCredits.filter((c) => c.employeeId === employeeId);
  const days = tl.attendanceDays.filter((d) => d.employeeId === employeeId);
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
