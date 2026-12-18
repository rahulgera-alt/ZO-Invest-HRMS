import "server-only";
import { and, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { leaveBalances, leavePlans } from "@/lib/leave";
import { hasYearEnd, splitClosing } from "@/lib/leave-plan-rules";
import { todayIST } from "@/lib/dates";

/** Active employees with the plan they are on (their own, or the default). */
export async function planMembers() {
  const db = await getDb();
  const [plans, people] = await Promise.all([
    leavePlans(),
    db.select({
      id: t.employees.id, name: t.employees.displayName, code: t.employees.code, title: t.employees.designation, pid: t.employees.leavePlanId,
      doj: t.employees.dateOfJoining, deptId: t.employees.departmentId, locId: t.employees.locationId,
    }).from(t.employees).where(ne(t.employees.status, "exited")).orderBy(t.employees.displayName),
  ]);
  const def = plans.find((p) => p.isDefault);
  return { plans, people: people.map((e) => ({ ...e, planId: plans.find((p) => p.id === e.pid)?.id ?? def?.id ?? 0 })) };
}

const processable = (plan: Awaited<ReturnType<typeof leavePlans>>[number]) => plan.types.filter((x) => x.pt.configured && x.type.active && hasYearEnd(x.pt.accrual));

/** Plans whose last calendar year still has to be processed (drives the red banner). */
export async function pendingYearEnd() {
  const db = await getDb();
  const year = Number(todayIST().slice(0, 4)) - 1;
  const [{ plans, people }, rows] = await Promise.all([planMembers(), db.select({ e: t.leaveYearEnd.employeeId, ty: t.leaveYearEnd.leaveTypeId }).from(t.leaveYearEnd).where(eq(t.leaveYearEnd.year, year))]);
  const have = new Set(rows.map((r) => `${r.e}:${r.ty}`));
  return plans.filter((p) => people.some((e) => e.planId === p.id && e.doj && e.doj <= `${year}-12-31` && processable(p).some((x) => !have.has(`${e.id}:${x.type.id}`)))).map((p) => ({ id: p.id, name: p.name, year }));
}

export type YearEndRow = {
  employeeId: number; name: string; code: string; leaveTypeId: number; type: string; rule: string; cap: number | null;
  closing: number; carried: number; encashed: number; lapsed: number; done: boolean;
};

/** Closing balances on 31 Dec for one plan and what its rules would do with them; processed rows show the saved result. */
export async function yearEnd(planId: number, year: number) {
  const db = await getDb();
  const { plans, people } = await planMembers();
  const plan = plans.find((p) => p.id === planId);
  const end = `${year}-12-31`;
  const inPlan = people.filter((e) => e.planId === planId);
  const members = inPlan.filter((e) => e.doj && e.doj <= end);
  const types = plan ? processable(plan) : [];
  const ids = members.map((m) => m.id);
  const [saved, waiting] = ids.length ? await Promise.all([
    db.select().from(t.leaveYearEnd).where(and(eq(t.leaveYearEnd.year, year), inArray(t.leaveYearEnd.employeeId, ids))),
    db.select({ id: t.leaveRequests.id }).from(t.leaveRequests).where(and(inArray(t.leaveRequests.employeeId, ids), eq(t.leaveRequests.status, "pending"), lte(t.leaveRequests.fromDate, end), gte(t.leaveRequests.toDate, `${year}-01-01`))),
  ]) : [[], []];
  const rows: YearEndRow[] = [];
  for (const m of members) {
    const bal = await leaveBalances(m.id, end);
    for (const { pt, type } of types) {
      const s = saved.find((x) => x.employeeId === m.id && x.leaveTypeId === type.id);
      const b = bal.find((x) => x.type.id === type.id);
      const closing = s ? Number(s.closing) : Math.round(((b?.accrued ?? 0) - (b?.consumed ?? 0)) * 100) / 100;
      const cap = pt.yearEndCap == null ? null : Number(pt.yearEndCap);
      const split = s ? { carried: Number(s.carried), encashed: Number(s.encashed), lapsed: Number(s.lapsed) } : splitClosing(closing, pt.yearEnd, cap);
      rows.push({ employeeId: m.id, name: m.name, code: m.code, leaveTypeId: type.id, type: type.name, rule: pt.yearEnd, cap, closing, ...split, done: !!s });
    }
  }
  return { rows, waiting: waiting.length, ended: todayIST() > end, noDoj: inPlan.filter((e) => !e.doj).map((e) => e.name) };
}
