import Link from "next/link";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { getSettings } from "@/lib/settings";
import { hmin } from "@/lib/fmt";
import { daysFor, filterOptions, people, range, shiftMinutes } from "@/lib/time-dash";
import { DashFilters, DashHead } from "@/components/time/dash-ui";

export const metadata = { title: "Time Attend · Overtime" };

/** Time worked beyond the shift length, per employee, for a date range. */
export default async function TimeOvertime({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; dept?: string; loc?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const { from, to } = range(sp.from, sp.to);
  const [opts, ps, settings] = await Promise.all([filterOptions(), people({ dept: Number(sp.dept) || undefined, loc: Number(sp.loc) || undefined }), getSettings()]);
  const shift = shiftMinutes(settings);
  const days = await daysFor(ps, from, to);
  const rows = ps.map((p) => {
    const ot = (days.get(p.id) ?? []).map((r) => Math.max(0, (r.grossMin ?? 0) - shift)).filter((x) => x > 0);
    const total = ot.reduce((s, x) => s + x, 0);
    return { p, days: ot.length, total, avg: ot.length ? Math.round(total / ot.length) : 0, max: ot.length ? Math.max(...ot) : 0 };
  }).sort((a, b) => b.total - a.total);
  return (
    <div className="ta">
      <DashHead title="Overtime">
        <DashFilters depts={opts.depts} locs={opts.locs} from={from} to={to} showRange />
      </DashHead>
      <p className="muted" style={{ fontSize: 12.5, margin: "-6px 0 14px" }}>Overtime = gross time in office beyond the {hmin(shift)} shift ({settings.shiftStart.slice(0, 5)}–{settings.shiftEnd.slice(0, 5)}).</p>
      <section className="card"><div className="scroll-x">
        <table className="grid ta-table">
          <thead><tr><th>Employee</th><th>Department</th><th>Days with overtime</th><th>Total overtime</th><th>Avg. per OT day</th><th>Longest</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.p.id}>
              <td><Link href={`/me/attendance?emp=${r.p.id}`}>{r.p.name}</Link><small>{r.p.code}</small></td><td>{r.p.dept}</td>
              <td>{r.days}</td><td><b>{hmin(r.total)}</b></td><td>{r.days ? hmin(r.avg) : "—"}</td><td>{r.days ? hmin(r.max) : "—"}</td>
            </tr>
          ))}</tbody>
        </table>
        {!rows.length ? <div className="empty">No employees match these filters.</div> : null}
      </div></section>
    </div>
  );
}
