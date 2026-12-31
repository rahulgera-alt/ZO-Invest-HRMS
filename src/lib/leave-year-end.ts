import "server-only";
import { getCoreState, getTimeLeaveState } from "@/lib/api-store";
import { leaveBalances, leavePlans } from "@/lib/leave";
import { hasYearEnd, splitClosing } from "@/lib/leave-plan-rules";
import { todayIST } from "@/lib/dates";

export async function planMembers() {
  const [plans, { employees }] = await Promise.all([leavePlans(), getCoreState()]);
  const people = employees
    .filter((e) => e.status !== "exited")
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .map((e) => ({ id: e.id, name: e.displayName, code: e.code, title: e.designation, pid: e.leavePlanId, doj: e.dateOfJoining, deptId: e.departmentId, locId: e.locationId }));
  const def = plans.find((p) => p.isDefault);
  return { plans, people: people.map((e) => ({ ...e, planId: plans.find((p) => p.id === e.pid)?.id ?? def?.id ?? "" })) };
}

const processable = (plan: Awaited<ReturnType<typeof leavePlans>>[number]) => plan.types.filter((x) => x.pt.configured && x.type.active && hasYearEnd(x.pt.accrual));

export async function pendingYearEnd() {
  const year = Number(todayIST().slice(0, 4)) - 1;
  const [{ plans, people }, { leaveYearEnd }] = await Promise.all([planMembers(), getTimeLeaveState()]);
  const have = new Set(leaveYearEnd.filter((r) => r.year === year).map((r) => `${r.employeeId}:${r.leaveTypeId}`));
  return plans
    .filter((p) => people.some((e) => e.planId === p.id && e.doj && e.doj <= `${year}-12-31` && processable(p).some((x) => !have.has(`${e.id}:${x.type.id}`))))
    .map((p) => ({ id: p.id, name: p.name, year }));
}

export type YearEndRow = {
  employeeId: string; name: string; code: string; leaveTypeId: string; type: string; rule: string; cap: number | null;
  closing: number; carried: number; encashed: number; lapsed: number; done: boolean;
};

export async function yearEnd(planId: string, year: number) {
  const [{ plans, people }, { leaveYearEnd, leaveRequests }] = await Promise.all([planMembers(), getTimeLeaveState()]);
  const plan = plans.find((p) => p.id === planId);
  const end = `${year}-12-31`;
  const inPlan = people.filter((e) => e.planId === planId);
  const members = inPlan.filter((e) => e.doj && e.doj <= end);
  const types = plan ? processable(plan) : [];
  const ids = new Set(members.map((m) => m.id));
  const saved = leaveYearEnd.filter((x) => x.year === year && ids.has(x.employeeId));
  const waiting = leaveRequests.filter((r) => ids.has(r.employeeId) && r.status === "pending" && r.fromDate <= end && r.toDate >= `${year}-01-01`).length;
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
  return { rows, waiting, ended: todayIST() > end, noDoj: inPlan.filter((e) => !e.doj).map((e) => e.name) };
}
