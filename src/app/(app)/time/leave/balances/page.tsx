import { requirePeopleAdmin } from "@/lib/auth/current";
import { leaveBalances } from "@/lib/leave";
import { planMembers } from "@/lib/leave-year-end";
import { filterOptions } from "@/lib/time-dash";
import { n2 } from "@/lib/fmt";
import { DashFilters, QuerySearch, QuerySelect } from "@/components/time/dash-filters";
import { BalancesTable } from "@/components/time/leave-admin-ui";

export const metadata = { title: "Leave Balances" };

export default async function LeaveBalancesPage({ searchParams }: { searchParams: Promise<{ dept?: string; loc?: string; plan?: string; q?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const [{ plans, people }, opts] = await Promise.all([planMembers(), filterOptions()]);
  const q = (sp.q ?? "").toLowerCase();
  const list = people.filter((e) => (!Number(sp.dept) || e.deptId === Number(sp.dept)) && (!Number(sp.loc) || e.locId === Number(sp.loc)) && (!Number(sp.plan) || e.planId === Number(sp.plan)) && (!q || `${e.name} ${e.code}`.toLowerCase().includes(q)));
  const bal = await Promise.all(list.map((e) => leaveBalances(e.id)));
  const types = [...new Map(bal.flat().sort((a, b) => a.type.sort - b.type.sort).map((b) => [b.type.id, { id: b.type.id, name: b.type.name }])).values()];
  return (
    <>
      <div className="ta-head"><div><h2>Leave balances</h2><p className="muted tp-subt">View and adjust leave balances for every employee</p></div></div>
      <div className="card lv-f">
        <DashFilters depts={opts.depts} locs={opts.locs} />
        <QuerySelect name="plan" label="Leave plan" allLabel="All Leave Plans" options={plans.map((p) => ({ value: String(p.id), label: p.name }))} />
        <QuerySearch placeholder="Search employee" />
      </div>
      <BalancesTable types={types} rows={list.map((e, i) => ({
        id: e.id, name: e.name, code: e.code, dept: opts.depts.find((d) => d.id === e.deptId)?.name ?? "", plan: plans.find((p) => p.id === e.planId)?.name ?? "—",
        cells: bal[i].map((b) => ({ typeId: b.type.id, available: Number.isFinite(b.available) ? b.available : null, tip: `Credited ${n2(b.accrued)} · Used ${n2(b.consumed)}${b.pending ? ` · Pending ${n2(b.pending)}` : ""}` })),
      }))} />
    </>
  );
}
