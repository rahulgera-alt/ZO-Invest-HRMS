import Link from "next/link";
import { exitCounts, listExits, tasksFor } from "@/lib/exits";
import { OWNER, TASK_STATUS } from "@/lib/exit-rules";
import { todayIST } from "@/lib/dates";
import { fD, MON } from "@/lib/fmt";
import { PersonLink } from "@/components/ui";
import { QuerySelect } from "@/components/time/dash-filters";
import { exitAdmin, filterOptions, Initiate } from "./shared";

export const metadata = { title: "Exits · Summary" };

type SP = { m?: string; by?: string; dept?: string; loc?: string };

export default async function ExitSummary({ searchParams }: { searchParams: Promise<SP> }) {
  await exitAdmin();
  const sp = await searchParams;
  const months = [3, 6, 12].includes(Number(sp.m)) ? Number(sp.m) : 6;
  const today = todayIST();
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - months + 1);
  const from = d.toISOString().slice(0, 7);
  const [counts, exits, opts] = await Promise.all([exitCounts(from), listExits(), filterOptions()]);
  const keys = Array.from({ length: months }, (_, i) => { const x = new Date(d); x.setUTCMonth(d.getUTCMonth() + i); return x.toISOString().slice(0, 7); });
  const per = keys.map((k) => ({ k, r: counts.filter((c) => c.month === k && c.type === "resignation").length, kept: counts.filter((c) => c.endMonth === k && c.status === "retained").length }));
  const max = Math.max(1, ...per.flatMap((x) => [x.r, x.kept]));
  const byStatus = (s: string) => exits.filter((x) => x.x.status === s).length;
  const thisMonth = exits.filter((x) => x.x.status === "exited" && x.x.lastWorkingDay.slice(0, 7) === today.slice(0, 7)).length;

  const scoped = exits.filter((x) => ["in_progress", "exited"].includes(x.x.status) && (!sp.dept || String(x.deptId) === sp.dept) && (!sp.loc || String(x.locId) === sp.loc));
  const tasks = await tasksFor(scoped.map((x) => x.x.id));
  const byExit = new Map(scoped.map((x) => [x.x.id, x]));
  const open = tasks.filter((x) => x.task.status !== "done");
  const overdue = open.filter((x) => x.task.dueDate < today);
  const byAssignee = sp.by === "assignee";
  const rows = new Map<string, { label: React.ReactNode; total: number; done: number; overdue: number; href: string }>();
  for (const { task, assignee } of tasks) {
    const ex = byExit.get(task.exitId)!;
    const k = byAssignee ? (assignee ?? "HR team") : String(ex.x.id);
    const r = rows.get(k) ?? { label: byAssignee ? <b>{assignee ?? "HR team"}</b> : <PersonLink id={ex.x.employeeId} name={ex.name} sub={`Last day ${fD(ex.x.lastWorkingDay)}`} />, total: 0, done: 0, overdue: 0, href: byAssignee ? `/org/exits/tasks?who=${encodeURIComponent(k)}` : `/org/exits/${ex.x.id}` };
    r.total++; if (task.status === "done") r.done++; else if (task.dueDate < today) r.overdue++;
    rows.set(k, r);
  }

  return (
    <>
      <div className="ta-head"><h2>Exits summary</h2><div className="ta-head-r"><Initiate /></div></div>
      <div className="ex-kpis">
        <Link href="/org/exits/process" className="card ex-kpi"><span>Under review</span><b>{byStatus("under_review")}</b></Link>
        <Link href="/org/exits/process?st=in_progress" className="card ex-kpi"><span>Serving notice</span><b>{byStatus("in_progress")}</b></Link>
        <Link href="/org/exits/process?st=exited" className="card ex-kpi"><span>Exited this month</span><b>{thisMonth}</b></Link>
        <Link href="/org/exits/reverted" className="card ex-kpi"><span>Retained / withdrawn</span><b>{byStatus("retained") + byStatus("withdrawn")}</b></Link>
        <Link href="/org/exits/tasks?overdue=1" className="card ex-kpi"><span>Overdue exit tasks</span><b style={overdue.length ? { color: "var(--bad)" } : undefined}>{overdue.length}</b></Link>
      </div>
      <div className="cols g2">
        <section className="card">
          <div className="card-h"><h3>Resigned vs retained</h3>
            <div className="seg">{[3, 6, 12].map((m) => <Link key={m} href={`/org/exits?m=${m}`} className={`btn sm ${m === months ? "pri" : "out"}`} style={{ borderRadius: 0 }}>{m} months</Link>)}</div></div>
          <div className="ex-chart" role="img" aria-label={`Resignations and retentions per month, last ${months} months`}>
            {per.map((x) => (
              <div key={x.k} className="col">
                <div className="bars">
                  <div className="bar r" style={{ height: `${(x.r / max) * 120}px` }} data-tip={`${x.r} resigned`} />
                  <div className="bar k" style={{ height: `${(x.kept / max) * 120}px` }} data-tip={`${x.kept} retained`} />
                </div>
                <small>{MON[Number(x.k.slice(5)) - 1]} {x.k.slice(2, 4)}</small>
              </div>
            ))}
          </div>
          <div className="ex-legend"><span><i style={{ background: "var(--bad)" }} />Resigned ({per.reduce((s, x) => s + x.r, 0)})</span><span><i style={{ background: "var(--ok)" }} />Retained ({per.reduce((s, x) => s + x.kept, 0)})</span></div>
        </section>
        <section className="card">
          <div className="card-h"><h3>Overdue task summary</h3><span className="count">{overdue.length}</span></div>
          {overdue.length ? (
            <table className="grid"><thead><tr><th>Owner</th><th>Overdue</th><th>Oldest due</th></tr></thead><tbody>
              {(["employee", "manager", "hr"] as const).map((o) => { const l = overdue.filter((x) => x.task.owner === o); return l.length ? <tr key={o}><td>{OWNER[o]}</td><td>{l.length}</td><td>{fD(l.map((x) => x.task.dueDate).sort()[0])}</td></tr> : null; })}
            </tbody></table>
          ) : <div className="empty small">No overdue exit tasks.</div>}
        </section>
      </div>
      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-h"><h3>Exit tasks</h3>
          <div className="ta-head-r">
            <div className="seg"><Link href={`/org/exits?${new URLSearchParams({ ...sp, by: "employee" })}`} className={`btn sm ${!byAssignee ? "pri" : "out"}`} style={{ borderRadius: 0 }}>By employee</Link><Link href={`/org/exits?${new URLSearchParams({ ...sp, by: "assignee" })}`} className={`btn sm ${byAssignee ? "pri" : "out"}`} style={{ borderRadius: 0 }}>By assignee</Link></div>
            <QuerySelect name="dept" label="Department" options={opts.depts} allLabel="All departments" />
            <QuerySelect name="loc" label="Location" options={opts.locs} allLabel="All locations" />
          </div></div>
        <div className="scroll-x">
          <table className="grid"><thead><tr><th>{byAssignee ? "Assignee" : "Employee"}</th><th>Total tasks</th><th>Completed</th><th>Pending</th><th>Overdue</th><th /></tr></thead>
            <tbody>{[...rows.values()].map((r, i) => <tr key={i}><td>{r.label}</td><td>{r.total}</td><td>{r.done}</td><td>{r.total - r.done}</td><td className={r.overdue ? "neg" : ""}>{r.overdue}</td><td><Link href={r.href}>View</Link></td></tr>)}
              {!rows.size ? <tr><td colSpan={6} className="empty">No exit tasks yet. They are assigned when an exit is accepted.</td></tr> : null}</tbody></table>
        </div>
        <p className="muted small" style={{ margin: 0, padding: "10px 16px" }}>Statuses: {Object.values(TASK_STATUS).join(", ")}. Open tasks: {open.length}.</p>
      </section>
    </>
  );
}
