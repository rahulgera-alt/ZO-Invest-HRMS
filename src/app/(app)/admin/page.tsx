import Link from "next/link";
import { getAuditState, getCoreState, getTimeLeaveState } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { headcount } from "@/lib/people";
import { leaveBalances } from "@/lib/leave";
import { buildDays, monthStats } from "@/lib/attendance";
import { monthStart, todayIST } from "@/lib/dates";
import { addDepartment, addLocation } from "@/app/actions/people";
import { MiniForm } from "@/components/mini-form";
import { Avatar } from "@/components/ui";
import { fD, MON, n2, pad } from "@/lib/fmt";

export const metadata = { title: "Admin" };

const PAGE = 50;
const ist = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string; action?: string; page?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const today = todayIST();

  const [hc, core, tl, allLog] = await Promise.all([headcount(), getCoreState(), getTimeLeaveState(), getAuditState()]);
  const active = core.employees.filter((e) => e.status !== "exited");
  const depts = [...core.departments]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((d) => ({ id: d.id, name: d.name, n: active.filter((e) => e.departmentId === d.id).length }));
  const locs = [...core.locations]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((l) => ({ id: l.id, name: l.name, n: active.filter((e) => e.locationId === l.id).length }));
  const qLower = (sp.q ?? "").toLowerCase();
  const filteredLog = allLog.filter((a) => (!qLower || a.summary.toLowerCase().includes(qLower)) && (!sp.action || a.action === sp.action));
  const total = filteredLog.length;
  const log = filteredLog.slice((page - 1) * PAGE, page * PAGE);
  const actions = [...new Set(allLog.map((a) => a.action))].sort();
  const g = {
    email: active.filter((e) => !e.email).length,
    title: active.filter((e) => !e.designation).length,
    dob: active.filter((e) => !e.dateOfBirth).length,
  };
  const people = [...active]
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .slice(0, 200)
    .map((e) => ({ id: e.id, name: e.displayName, email: e.email, doj: e.dateOfJoining }));
  const pend = tl.leaveRequests.filter((r) => r.status === "pending").length;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const qs = (p: number) => `/admin?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.action ? { action: sp.action } : {}), page: String(p) })}`;

  const team = await Promise.all(people.map(async (p) => {
    const [bal, days] = await Promise.all([leaveBalances(p.id), buildDays(p.id, p.doj && p.doj > monthStart(today.slice(0, 7)) ? p.doj : monthStart(today.slice(0, 7)), today)]);
    const el = bal.find((b) => b.type.accrual === "monthly_upfront");
    const other = bal.find((b) => b.type.accrual === "annual_fixed");
    return { p, el, other, st: monthStats(days) };
  }));
  const totalAvail = team.reduce((s, x) => s + (x.el?.available ?? 0), 0);
  const negs = team.filter((x) => x.el && x.el.available <= 0).length;
  const lateTot = team.reduce((s, x) => s + x.st.late, 0);
  const otherName = team.find((x) => x.other)?.other?.type.name ?? "Other leave";

  return (
    <>
      <div className="kpis">
        <div className="card kpi"><span>Team members</span><b>{hc.active}</b><small>{hc.by.exited ?? 0} exited</small></div>
        <Link className="card kpi" href="/inbox" style={{ color: "inherit", textDecoration: "none" }}><span>Pending requests</span><b>{pend}</b><small>Click to review</small></Link>
        <div className="card kpi"><span>EL available (team)</span><b className={totalAvail < 0 ? "neg" : ""}>{n2(totalAvail)}</b><small>{negs ? `${negs} with no balance` : "Everyone has balance"}</small></div>
        <div className="card kpi"><span>Late arrivals · MTD</span><b>{lateTot}</b><small>First IN after shift start</small></div>
        <div className="card kpi" data-tip="Employees without a work email can't sign in"><span>Profile gaps</span><b className={g.email ? "neg" : ""}>{g.email + g.title + g.dob}</b><small>{g.email} email · {g.title} title · {g.dob} birthday</small></div>
      </div>

      <div className="sec-title">Team <small>Click a name to open that member&apos;s attendance</small>
        <span className="right"><Link className="btn pri" href="/org/add-employee">Add employee</Link><a className="btn out" href="/api/export/people">Export CSV</a></span></div>
      <div className="card scroll-x"><table className="grid"><thead><tr>
        <th>Employee</th><th>DOJ</th><th className="num" data-tip="Prorated till Dec">Annual quota</th><th className="num">Accrued</th><th className="num">Consumed</th><th className="num">Available</th><th className="num">Pending</th><th className="num">{otherName} left</th>
        <th className="num">Present MTD</th><th className="num">WFH</th><th className="num">Absent</th><th className="num">Late</th><th>Avg first IN</th></tr></thead>
        <tbody>
          {team.map(({ p, el, other, st }) => (
            <tr key={p.id}>
              <td><Link href={`/me/attendance?emp=${p.id}`} className="person"><Avatar name={p.name} size="sm" /><span><b>{p.name}</b><small>{p.email ?? "email not set"}</small></span></Link></td>
              <td>{p.doj ? fD(p.doj) : "—"}</td>
              <td className="num">{n2(el?.annualQuota ?? 0)}</td><td className="num">{n2(el?.accrued ?? 0)}</td><td className="num">{n2(el?.consumed ?? 0)}</td>
              <td className={`num ${el && el.available <= 0 ? "neg" : ""}`}><b>{n2(el?.available ?? 0)}</b></td><td className="num">{n2(el?.pending ?? 0)}</td><td className="num">{other ? n2(other.available) : "—"}</td>
              <td className="num">{st.present}</td><td className="num">{st.wfh + st.on_duty}</td><td className="num">{st.absent}</td><td className="num">{st.late}</td>
              <td>{st.avgInSec != null ? `${pad(Math.floor(st.avgInSec / 3600) % 12 || 12)}:${pad(Math.floor((st.avgInSec % 3600) / 60))} ${st.avgInSec < 43200 ? "AM" : "PM"}` : "—"}</td>
            </tr>
          ))}
        </tbody></table></div>

      <div className="cols g2" style={{ marginTop: 26 }}>
        <div className="card">
          <div className="card-h"><h3>Departments</h3><span className="count">{depts.length}</span></div>
          <div className="card-b" style={{ display: "grid", gap: 10 }}>
            {depts.map((d) => <div key={d.id} className="row" style={{ justifyContent: "space-between" }}><Link href={`/org?dept=${d.id}`}>{d.name}</Link><span className="muted">{d.n} people</span></div>)}
            <MiniForm action={addDepartment} placeholder="New department name" label="New department" />
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h3>Locations</h3><span className="count">{locs.length}</span></div>
          <div className="card-b" style={{ display: "grid", gap: 10 }}>
            {locs.map((d) => <div key={d.id} className="row" style={{ justifyContent: "space-between" }}><Link href={`/org?loc=${d.id}`}>{d.name}</Link><span className="muted">{d.n} people</span></div>)}
            <MiniForm action={addLocation} placeholder="New location" label="New location" />
          </div>
        </div>
      </div>

      <div className="sec-title">Audit log <small>Every change, who made it and when · {MON[Number(today.slice(5, 7)) - 1]} {today.slice(0, 4)}</small></div>
      <div className="card">
        <form className="toolbar">
          <div className="chips">
            <Link href="/admin" className={!sp.action ? "on" : ""}>All</Link>
            {actions.slice(0, 8).map((action) => <Link key={action} href={`/admin?action=${encodeURIComponent(action)}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`} className={sp.action === action ? "on" : ""}>{action.replace(/_/g, " ").toLowerCase()}</Link>)}
          </div>
          {sp.action ? <input type="hidden" name="action" value={sp.action} /> : null}
          <input className="inp" name="q" defaultValue={sp.q} placeholder="Search summaries" aria-label="Search audit log" style={{ marginLeft: "auto", width: 240 }} />
          <button className="btn out">Search</button>
        </form>
        <div className="audit">
          {log.length ? log.map((a) => (
            <div key={a.id}>
              <span>{ist(a.at)}</span>
              <span style={{ fontWeight: 500 }}>{a.action}</span>
              <span className="muted">{a.actorId ? <Link href={`/people/${a.actorId}`}>{a.actorLabel}</Link> : a.actorLabel} · {a.summary}
                {a.changes ? (
                  <details className="small"><summary>{Object.keys(a.changes).length} field(s)</summary>
                    {Object.entries(a.changes).map(([k, c]) => <div key={k}><b>{k}</b>: {String(c.from ?? "—")} → {String(c.to ?? "—")}</div>)}
                  </details>
                ) : null}</span>
            </div>
          )) : <div className="empty" style={{ display: "block" }}>No activity yet.</div>}
        </div>
        {pages > 1 ? (
          <div className="toolbar" style={{ justifyContent: "flex-end", borderTop: "1px solid var(--line2)" }}>
            {page > 1 ? <Link className="btn out sm" href={qs(page - 1)}>Previous</Link> : null}
            <span className="muted small">Page {page} of {pages}</span>
            {page < pages ? <Link className="btn out sm" href={qs(page + 1)}>Next</Link> : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
