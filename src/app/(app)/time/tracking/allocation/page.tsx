import { deptMap, empMap, getCoreState, locMap } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { allPolicies } from "@/lib/time-policy";
import { filterOptions } from "@/lib/time-dash";
import { DashFilters, QuerySearch, QuerySelect } from "@/components/time/dash-filters";
import { AllocationTable } from "@/components/time/policy-ui";

export const metadata = { title: "Time Tracking Policy Allocation" };

export default async function TrackingAllocation({ searchParams }: { searchParams: Promise<{ dept?: string; loc?: string; policy?: string; q?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const [opts, all, core] = await Promise.all([filterOptions(), allPolicies(), getCoreState()]);
  const em = empMap(core.employees), dm = deptMap(core.departments), lm = locMap(core.locations);
  const qLower = (sp.q ?? "").toLowerCase();
  const def = all.find((p) => p.isDefault);
  const rows = core.employees
    .filter((e) => e.status !== "exited")
    .filter((e) => !sp.dept || e.departmentId === sp.dept)
    .filter((e) => !sp.loc || e.locationId === sp.loc)
    .filter((e) => !qLower || `${e.displayName} ${e.code}`.toLowerCase().includes(qLower))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .map((e) => {
      const p = all.find((x) => x.id === e.timePolicyId) ?? def;
      return {
        id: e.id, name: e.displayName, title: e.designation ?? "", code: e.code,
        dept: e.departmentId ? dm.get(e.departmentId)?.name ?? "" : "",
        loc: e.locationId ? lm.get(e.locationId)?.name ?? "" : "",
        manager: e.managerId ? em.get(e.managerId)?.displayName ?? "" : "",
        policyId: p?.id ?? "", policy: p?.name ?? "—",
      };
    })
    .filter((r) => !sp.policy || r.policyId === sp.policy);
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
