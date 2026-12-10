import "server-only";
import type { Viewer } from "@/lib/auth/current";
import type * as t from "@/db/schema";
import { leaveBalances, leaveHistory, leaveLedger, type Balance } from "@/lib/leave";
import { getHolidays, getSettings } from "@/lib/settings";
import { addDays, todayIST } from "@/lib/dates";
import { fD, n2 } from "@/lib/fmt";
import type { KekaData } from "@/components/time/leave-ui";
import type { ApplyProps } from "@/components/time/apply-leave";

const shown = (b: Balance) => b.type.accrual !== "credits_only" || b.accrued > 0;

/** Everything the Home and Leave pages need for balance cards and the Request Leave drawer. */
export async function leaveView(v: Viewer, emp: t.Employee, opts: { ledger?: boolean } = {}) {
  const today = todayIST();
  const [balances, history, hol, settings, ledger] = await Promise.all([
    leaveBalances(emp.id), leaveHistory(emp.id), getHolidays(), getSettings(), opts.ledger ? leaveLedger(emp.id) : Promise.resolve(null),
  ]);
  const self = emp.id === v.id;
  const canApply = self || v.isPeopleAdmin;

  const kekas: (KekaData & { code: string; accrual: string })[] = balances.filter(shown).map((b) => {
    const earned = b.type.accrual === "monthly_upfront";
    const unlimited = b.type.accrual === "unlimited";
    const avail = b.available;
    const l = ledger?.[b.type.id];
    if (unlimited) {
      return {
        code: b.type.code, accrual: b.type.accrual, title: b.type.name, who: emp.displayName, earned: false, unlimited: true, available: null, used: b.consumed,
        facts: [
          { k: "Available", v: "∞" },
          { k: "Consumed", v: `${n2(b.consumed)} days`, tip: `Taken in ${today.slice(0, 4)}${b.pending ? `; ${n2(b.pending)} more pending approval` : ""}` },
          { k: "Annual quota", v: "∞", tip: b.type.paid ? undefined : "No limit. Unpaid days are deducted from salary." },
        ],
        details: l ? { transactions: l.transactions, monthly: [], policy: b.type.policy ?? "", sum: [{ k: "Available", v: "∞" }, { k: "Consumed", v: n2(b.consumed) }, { k: "Pending", v: n2(b.pending) }] } : undefined,
      };
    }
    const facts: KekaData["facts"] = earned
      ? [
        { k: "Available", v: `${n2(avail)} days`, neg: avail < 0 },
        { k: "Consumed", v: `${n2(b.consumed)} days`, tip: `Leave taken plus absent days${b.breakdown.absenceDays ? ` (${n2(b.breakdown.absenceDays)} absent)` : ""}` },
        { k: "Accrued so far", v: `${n2(b.accrued)} days`, tip: `${n2(Number(b.type.quota))} upfront every month, joining month prorated${b.breakdown.adjustments ? `; ${n2(b.breakdown.adjustments)} adjusted by HR` : ""}` },
        { k: "Annual quota", v: `${n2(b.annualQuota ?? 0)} days`, tip: `Prorated till 31 Dec from date of joining${emp.dateOfJoining ? ` (${fD(emp.dateOfJoining)})` : ""}` },
      ]
      : [
        { k: "Available", v: `${n2(avail)} days`, neg: avail < 0 },
        { k: "Consumed", v: `${n2(b.consumed)} days` },
        { k: "Pending", v: `${n2(b.pending)} days` },
        b.type.accrual === "credits_only"
          ? { k: b.expired ? "Expired" : "Earned", v: `${n2(b.expired || b.accrued)} days` }
          : { k: "Annual quota", v: `${n2(b.annualQuota ?? 0)} days`, tip: `Up to ${n2(Number(b.type.quota))} days per calendar year` },
      ];
    return {
      code: b.type.code, accrual: b.type.accrual, title: b.type.name, who: emp.displayName, earned, available: avail,
      used: earned ? b.consumed : b.consumed + b.pending, facts,
      details: l ? {
        transactions: l.transactions, monthly: l.monthly, policy: b.type.policy ?? "",
        sum: earned
          ? [{ k: "Available", v: n2(avail), neg: avail < 0 }, { k: "Accrued so far", v: n2(b.accrued) }, { k: "Consumed", v: n2(b.consumed) }, { k: "Annual quota", v: n2(b.annualQuota ?? 0) }]
          : [{ k: "Available", v: n2(avail) }, { k: "Consumed", v: n2(b.consumed) }, { k: "Quota", v: n2(b.annualQuota ?? b.accrued) }],
      } : undefined,
    };
  });

  const taken = history.filter(({ r }) => ["recorded", "approved", "pending"].includes(r.status)).flatMap(({ r }) => r.dates.filter((d) => d.portion > 0).map((d) => d.date));
  const apply: ApplyProps | null = canApply ? {
    employeeId: emp.id,
    forName: self ? undefined : emp.displayName,
    types: balances.filter((b) => b.type.accrual !== "credits_only" || b.accrued > 0).map((b) => ({
      id: b.type.id, name: b.type.name, available: Number.isFinite(b.available) ? b.available : null, pending: b.pending, annualQuota: b.annualQuota,
      allowHalfDay: !!b.type.allowHalfDay, sandwich: !!b.type.sandwich, policy: b.type.policy ?? "",
    })),
    holidays: hol.list.map((h) => ({ date: h.date, name: h.name })),
    weeklyOffs: settings.weeklyOffs,
    taken,
    minDate: v.isPeopleAdmin ? (emp.dateOfJoining ?? addDays(today, -365)) : [emp.dateOfJoining ?? "", addDays(today, -60)].sort().at(-1)!,
    maxDate: addDays(today, 365),
    today,
  } : null;

  return { balances, history, kekas, apply, canApply, self, today, holidays: hol.list, settings };
}
