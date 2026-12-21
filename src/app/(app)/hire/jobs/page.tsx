import Link from "next/link";
import { and, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { canSeeJob, isHireAdmin, listJobs } from "@/lib/hire";
import { inr, JOB_STATUS, VISIBILITY } from "@/lib/hire-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { Avatar } from "@/components/ui";
import { QuerySearch, QuerySelect } from "@/components/time/dash-filters";

export const metadata = { title: "Hire · Jobs" };

type SP = { status?: string; dept?: string; loc?: string; hm?: string; q?: string; priority?: string; overdue?: string; view?: string };
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export default async function Jobs({ searchParams }: { searchParams: Promise<SP> }) {
  const v = await requireViewer();
  const admin = isHireAdmin(v);
  const sp = await searchParams;
  const today = todayIST();
  const db = await getDb();
  const req = alias(t.employees, "req");
  const [all, reqs] = await Promise.all([
    listJobs(),
    admin ? db.select({ r: t.requisitions, dept: t.departments.name, loc: t.locations.name, by: req.displayName }).from(t.requisitions)
      .leftJoin(t.jobs, eq(t.jobs.requisitionId, t.requisitions.id)).leftJoin(t.departments, eq(t.requisitions.departmentId, t.departments.id))
      .leftJoin(t.locations, eq(t.requisitions.locationId, t.locations.id)).leftJoin(req, eq(t.requisitions.requestedById, req.id))
      .where(and(eq(t.requisitions.status, "approved"), isNull(t.jobs.id))).orderBy(t.requisitions.dueDate) : Promise.resolve([]),
  ]);
  const mine = all.filter((j) => canSeeJob(v, j.j));
  const status = sp.status ?? "active";
  const q = (sp.q ?? "").toLowerCase();
  const list = mine.filter((j) => (status === "all" || (status === "active" ? ["open", "on_hold"].includes(j.j.status) : j.j.status === status))
    && (!sp.dept || String(j.j.departmentId) === sp.dept) && (!sp.loc || String(j.j.locationId) === sp.loc) && (!sp.hm || String(j.j.hiringManagerId) === sp.hm)
    && (!sp.priority || j.j.priority) && (!sp.overdue || (j.j.targetDate && j.j.targetDate < today && j.j.status === "open"))
    && (!q || `${j.j.title} ${j.j.code}`.toLowerCase().includes(q)));
  const opt = (pairs: [number | null, string | null][]) => [...new Map(pairs.filter(([id, n]) => id && n).map(([id, n]) => [String(id), n!])).entries()].map(([value, label]) => ({ value, label }));
  const qs = (patch: Record<string, string>) => `/hire/jobs?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, x]) => x)), ...patch })}`;
  const list_ = sp.view === "list";
  return (
    <>
      {admin && reqs.length ? (
        <section className="card" style={{ marginBottom: 16 }}>
          <div className="card-h"><h3>Approved requisitions</h3><span className="count">{reqs.length}</span><Link href="/hire/requisitions" style={{ marginLeft: "auto" }}>View all</Link></div>
          <div className="scroll-x"><table className="grid"><thead><tr><th>Requisition</th><th>Openings</th><th>Due</th><th>Budget</th><th>Requested by</th><th>Location</th><th /></tr></thead><tbody>
            {reqs.slice(0, 5).map(({ r, dept, loc, by }) => { const d = days(today, r.dueDate); return (
              <tr key={r.id}><td><Link href={`/hire/requisitions/${r.id}`}><b>{r.title}</b></Link><div className="muted small">{dept ?? "—"} · {r.kind === "backfill" ? "Backfill" : "New position"}</div></td>
                <td>{r.openings}</td><td className={d < 0 ? "neg" : ""}>{fD(r.dueDate)}<div className="small">{d < 0 ? `${-d} days overdue` : `in ${d} days`}</div></td>
                <td>{r.budgetMin || r.budgetMax ? `${inr(r.budgetMin) || "—"} – ${inr(r.budgetMax) || "—"}` : "—"}</td><td>{by}</td><td>{loc ?? "—"}</td>
                <td><Link className="btn pri sm" href={`/hire/jobs/new?req=${r.id}`}>Start hiring</Link></td></tr>); })}
          </tbody></table></div>
        </section>
      ) : null}
      <div className="ta-head"><h2>{status === "active" ? "Active jobs" : "Jobs"} <span className="muted">({list.length})</span></h2>
        <div className="ta-head-r">
          <QuerySelect name="status" label="Status" allLabel="Active jobs" options={[{ value: "all", label: "All jobs" }, { value: "open", label: "Open" }, { value: "on_hold", label: "On hold" }, { value: "filled", label: "Filled" }, { value: "closed", label: "Closed" }]} />
          <QuerySelect name="dept" label="Department" allLabel="All departments" options={opt(mine.map((j) => [j.j.departmentId, j.dept]))} />
          <QuerySelect name="loc" label="Location" allLabel="All locations" options={opt(mine.map((j) => [j.j.locationId, j.loc]))} />
          <QuerySelect name="hm" label="Hiring manager" allLabel="Any hiring manager" options={opt(mine.map((j) => [j.j.hiringManagerId, j.hm]))} />
          <QuerySearch placeholder="Search jobs" />
          <Link className={`btn sm ${sp.priority ? "pri" : "out"}`} href={qs({ priority: sp.priority ? "" : "1" })}>★ Priority only</Link>
          <div className="seg"><Link href={qs({ view: "" })} className={`btn sm ${!list_ ? "pri" : "out"}`} style={{ borderRadius: 0 }}>Cards</Link><Link href={qs({ view: "list" })} className={`btn sm ${list_ ? "pri" : "out"}`} style={{ borderRadius: 0 }}>List</Link></div>
          {admin ? <Link className="btn pri" href="/hire/jobs/new">+ Create Job</Link> : null}
        </div></div>
      {list_ ? (
        <section className="card scroll-x"><table className="grid"><thead><tr><th>Job</th><th>Department · Location</th><th>Candidates</th><th>Hired / openings</th><th>Target date</th><th>Visibility</th><th>Status</th></tr></thead><tbody>
          {list.map((j) => <tr key={j.j.id}><td><Link href={`/hire/jobs/${j.j.id}`}><b>{j.j.priority ? "★ " : ""}{j.j.title}</b></Link><div className="muted small">{j.j.code}</div></td><td>{[j.dept, j.loc].filter(Boolean).join(" · ") || "—"}</td><td>{j.active}</td><td>{j.hired} / {j.j.openings}</td>
            <td className={j.j.targetDate && j.j.targetDate < today && j.j.status === "open" ? "neg" : ""}>{j.j.targetDate ? fD(j.j.targetDate) : "—"}</td><td><span className={`pill ${VISIBILITY[j.j.visibility][1]}`}>{VISIBILITY[j.j.visibility][0]}</span></td><td><span className={`pill ${JOB_STATUS[j.j.status][1]}`}>{JOB_STATUS[j.j.status][0]}</span></td></tr>)}
          {!list.length ? <tr><td colSpan={7} className="empty">No jobs match.</td></tr> : null}</tbody></table></section>
      ) : (
        <div className="hr-jobs">
          {list.map((j) => {
            const d = j.j.targetDate ? days(today, j.j.targetDate) : null;
            return (
              <Link key={j.j.id} href={`/hire/jobs/${j.j.id}`} className="card hr-job">
                <div className="hr-job-h"><b>{j.j.priority ? <span title="Priority">★ </span> : null}{j.j.title}</b><span className={`pill sm ${VISIBILITY[j.j.visibility][1]}`}>{VISIBILITY[j.j.visibility][0]}</span></div>
                <small className="muted">{j.j.code} · {[j.dept, j.loc].filter(Boolean).join(" · ") || "—"}</small>
                <div className="hr-job-n"><div><b>{j.active}</b><span>candidates</span></div><div><b>{j.hired}/{j.j.openings}</b><span>hired</span></div><div><b>{j.fresh}</b><span>new this week</span></div><div><b>{j.archived}</b><span>archived</span></div></div>
                <div className="hr-job-f">
                  <span className={d != null && d < 0 && j.j.status === "open" ? "neg" : "muted"}>{d == null ? "No target date" : j.j.status !== "open" ? JOB_STATUS[j.j.status][0] : d < 0 ? `${-d} days overdue` : `Target in ${d} days`}</span>
                  <span className="hr-team">{[j.hm, j.rec].filter(Boolean).map((n) => <Avatar key={n} name={n!} size="sm" />)}</span>
                </div>
              </Link>
            );
          })}
          {!list.length ? <div className="card empty">{admin ? "No jobs here. Create one, or start hiring from an approved requisition." : "You're not on the hiring team for any job."}</div> : null}
        </div>
      )}
    </>
  );
}
