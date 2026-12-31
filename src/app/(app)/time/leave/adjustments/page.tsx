import { empMap, getCoreState, getTimeLeaveState } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { fD, n2 } from "@/lib/fmt";
import { todayIST } from "@/lib/dates";
import { planMembers } from "@/lib/leave-year-end";
import { OpeningImport } from "@/components/time/leave-admin-ui";

export const metadata = { title: "Initial Leave Adjustments" };

export default async function InitialAdjustments() {
  await requirePeopleAdmin();
  const [{ plans, people }, core, tl] = await Promise.all([planMembers(), getCoreState(), getTimeLeaveState()]);
  const em = empMap(core.employees);
  const ltMap = new Map(tl.leaveTypes.map((x) => [x.id, x]));
  const rows = tl.leaveCredits
    .filter((c) => c.source === "opening")
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((c) => {
      const emp = em.get(c.employeeId);
      const by = c.createdById ? em.get(c.createdById) : undefined;
      return { c, name: emp?.displayName ?? "Former employee", code: emp?.code ?? "", type: ltMap.get(c.leaveTypeId)?.name ?? "Leave", by: by?.displayName ?? null };
    });
  const template = people.flatMap((e) => { const ty = plans.find((p) => p.id === e.planId)?.types.find((x) => x.pt.configured && x.type.active && x.pt.accrual !== "unlimited"); return ty ? [`${e.code},${ty.type.code},,${todayIST()},`] : []; });
  return (
    <>
      <div className="ta-head"><div><h2>Initial adjustments</h2><p className="muted tp-subt">Load opening leave balances when people move over from another system</p></div></div>
      <OpeningImport template={template} />
      <section className="card" style={{ marginTop: 18 }}>
        <div className="lp-bar"><b>Opening balances loaded</b></div>
        {rows.length ? (
          <div className="scroll-x" style={{ marginTop: 0 }}>
            <table className="grid ta-table"><thead><tr><th>Employee</th><th>Leave type</th><th>Days</th><th>As of</th><th>Note</th><th>Added by</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.c.id}><td>{r.name}<small>{r.code}</small></td><td>{r.type}</td><td>{Number(r.c.days) > 0 ? "+" : ""}{n2(Number(r.c.days))}</td><td>{fD(r.c.effectiveOn)}</td><td style={{ whiteSpace: "normal" }}>{r.c.reason}</td><td>{r.by ?? "—"}</td></tr>)}</tbody></table>
          </div>
        ) : <div className="empty">None yet.</div>}
      </section>
    </>
  );
}
