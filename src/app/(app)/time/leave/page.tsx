import Link from "next/link";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { activeLeaveTypes, leaveBalances } from "@/lib/leave";
import { n2 } from "@/lib/fmt";
import { filterOptions, people } from "@/lib/time-dash";
import { DashFilters, DashHead } from "@/components/time/dash-ui";

export const metadata = { title: "Time Attend · Leave" };

/** Everyone's leave balances in one table: available / credited for each active leave type. */
export default async function TimeLeave({ searchParams }: { searchParams: Promise<{ dept?: string; loc?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const [opts, ps, types] = await Promise.all([filterOptions(), people({ dept: Number(sp.dept) || undefined, loc: Number(sp.loc) || undefined }), activeLeaveTypes()]);
  const bal = new Map(await Promise.all(ps.map(async (p) => [p.id, await leaveBalances(p.id)] as const)));
  return (
    <div className="ta">
      <DashHead title="Leave balances"><DashFilters depts={opts.depts} locs={opts.locs} /></DashHead>
      <section className="card"><div className="scroll-x">
        <table className="grid ta-table">
          <thead><tr><th>Employee</th><th>Department</th>{types.map((x) => <th key={x.id}>{x.name}<small style={{ textTransform: "none", fontWeight: 400 }}>available / credited</small></th>)}<th>Pending</th></tr></thead>
          <tbody>{ps.map((p) => {
            const bs = bal.get(p.id) ?? [];
            return (
              <tr key={p.id}>
                <td><Link href={`/me/leave?emp=${p.id}`}>{p.name}</Link><small>{p.code}</small></td><td>{p.dept}</td>
                {types.map((x) => {
                  const b = bs.find((y) => y.type.id === x.id);
                  if (!b) return <td key={x.id}>—</td>;
                  if (x.accrual === "unlimited") return <td key={x.id}>∞ <small>{n2(b.consumed)} used</small></td>;
                  return <td key={x.id}><b style={{ color: b.available < 0 ? "var(--bad)" : undefined }}>{n2(b.available)}</b> / {n2(b.accrued)}<small>{n2(b.consumed)} used</small></td>;
                })}
                <td>{n2(bs.reduce((s, b) => s + b.pending, 0))}</td>
              </tr>
            );
          })}</tbody>
        </table>
        {!ps.length ? <div className="empty">No employees match these filters.</div> : null}
      </div></section>
      <p className="muted" style={{ fontSize: 12 }}>To credit or deduct days, use <Link href="/time/settings">Settings → Balance adjustments</Link>.</p>
    </div>
  );
}
