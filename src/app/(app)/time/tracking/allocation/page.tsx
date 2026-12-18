import { and, asc, eq, ilike, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { allPolicies } from "@/lib/time-policy";
import { filterOptions } from "@/lib/time-dash";
import { DashFilters, QuerySearch, QuerySelect } from "@/components/time/dash-filters";
import { AllocationTable } from "@/components/time/policy-ui";

export const metadata = { title: "Time Tracking Policy Allocation" };

/** Keka "Time Tracking Policy Allocation": who is on which policy. */
export default async function TrackingAllocation({ searchParams }: { searchParams: Promise<{ dept?: string; loc?: string; policy?: string; q?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const db = await getDb();
  const mgr = alias(t.employees, "mgr");
  const conds = [ne(t.employees.status, "exited")];
  if (Number(sp.dept)) conds.push(eq(t.employees.departmentId, Number(sp.dept)));
  if (Number(sp.loc)) conds.push(eq(t.employees.locationId, Number(sp.loc)));
  if (sp.q) conds.push(or(ilike(t.employees.displayName, `%${sp.q}%`), ilike(t.employees.code, `%${sp.q}%`))!);
  const [opts, all, staff] = await Promise.all([
    filterOptions(),
    allPolicies(),
    db.select({
      id: t.employees.id, name: t.employees.displayName, title: t.employees.designation, code: t.employees.code, pid: t.employees.timePolicyId,
      dept: t.departments.name, loc: t.locations.name, manager: mgr.displayName,
    }).from(t.employees)
      .leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id))
      .leftJoin(t.locations, eq(t.employees.locationId, t.locations.id))
      .leftJoin(mgr, eq(t.employees.managerId, mgr.id))
      .where(and(...conds)).orderBy(asc(t.employees.displayName)),
  ]);
  const def = all.find((p) => p.isDefault);
  const rows = staff.map((e) => {
    const p = all.find((x) => x.id === e.pid) ?? def;
    return { id: e.id, name: e.name, title: e.title ?? "", code: e.code, dept: e.dept ?? "", loc: e.loc ?? "", manager: e.manager ?? "", policyId: p?.id ?? 0, policy: p?.name ?? "—" };
  }).filter((r) => !Number(sp.policy) || r.policyId === Number(sp.policy));
  return (
    <>
      <div className="ta-head"><h2>Time Tracking Policy Allocation</h2></div>
      <div className="card lv-f">
        <DashFilters depts={opts.depts} locs={opts.locs} />
        <QuerySelect name="policy" label="Capture scheme" allLabel="All Capture Schemes" options={all.map((p) => ({ value: String(p.id), label: p.name }))} />
        <QuerySearch placeholder="Search employee" />
      </div>
      <AllocationTable rows={rows} policies={all.map((p) => ({ id: p.id, name: p.name }))} />
    </>
  );
}
