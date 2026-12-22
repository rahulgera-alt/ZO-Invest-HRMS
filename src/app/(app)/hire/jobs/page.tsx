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
import { Caret, Drop } from "@/components/hire/job-ui";
import { Head } from "@/components/hire/parts";

export const metadata = { title: "Hire · Jobs" };

type SP = { status?: string; dept?: string; loc?: string; hm?: string; rec?: string; q?: string; priority?: string; overdue?: string; view?: string; reqs?: string };
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const LABEL: Record<string, string> = { active: "Active Jobs", all: "All Jobs", open: "Open Jobs", on_hold: "On Hold Jobs", filled: "Filled Jobs", closed: "Closed Jobs" };
const Ico = ({ d, c }: { d: string; c?: string }) => <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke={c ?? "currentColor"} strokeWidth="1.6" aria-hidden><path d={d} /></svg>;
const PEOPLE = "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 19c0-3.300 2.700-5 6-5s6 1.700 6 5M16 5.500a3 3 0 0 1 0 5.500M17.500 14.300c2 .6 3.500 2 3.500 4.700";
const TICK = "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12.500l2.700 2.700L16 9.500";
const CAL = "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4";

/** Keka's Jobs: approved requisitions on top, then the jobs with filters, as cards or a list. */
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
  const status = sp.status && LABEL[sp.status] ? sp.status : "active";
  const q = (sp.q ?? "").toLowerCase();
  const late = (j: (typeof mine)[number]) => !!j.j.targetDate && j.j.targetDate < today && ["open", "on_hold"].includes(j.j.status) && j.hired < j.j.openings;
  const list = mine.filter((j) => (status === "all" || (status === "active" ? ["open", "on_hold"].includes(j.j.status) : j.j.status === status))
    && (!sp.dept || String(j.j.departmentId) === sp.dept) && (!sp.loc || String(j.j.locationId) === sp.loc) && (!sp.hm || String(j.j.hiringManagerId) === sp.hm) && (!sp.rec || String(j.j.recruiterId) === sp.rec)
    && (!sp.priority || j.j.priority) && (!sp.overdue || late(j))
    && (!q || `${j.j.title} ${j.j.code} ${j.dept ?? ""}`.toLowerCase().includes(q)));
  const opt = (pairs: [number | null, string | null][]) => [...new Map(pairs.filter(([id, n]) => id && n).map(([id, n]) => [String(id), n!])).entries()].map(([value, label]) => ({ value, label }));
  const qs = (patch: Partial<Record<keyof SP, string>>) => { const s = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, x]) => x) as [string, string][]).toString(); return `/hire/jobs${s ? `?${s}` : ""}`; };
  const table = sp.view === "list";
  const shownReqs = sp.reqs === "all" ? reqs : reqs.slice(0, 3);
  return (
    <>
      {admin ? (
        <>
          <Head title={`Approved requisition (${reqs.length})`} sub="Here you can find all the requisitions of this organisation."><Link className="hk-link" href="/hire/requisitions">View all requisitions</Link></Head>
          <section className="card kq-req"><div className="scroll-x"><table className="grid"><thead><tr><th>Job title</th><th>Number of openings</th><th>Hiring due in</th><th>Budget</th><th>Requested by</th><th>Location</th><th>Take action</th></tr></thead><tbody>
            {shownReqs.map(({ r, dept, loc, by }) => { const d = days(today, r.dueDate); return (
              <tr key={r.id}><td><Link className="hk-link" href={`/hire/requisitions/${r.id}`}>{r.title}</Link><div className="small">{dept ?? "Not Specified"} &gt; {r.title} | REQ-{r.id}</div></td>
                <td>{r.openings}</td><td className={d < 0 ? "neg" : ""}>{d < 0 ? `${-d} days overdue` : d === 0 ? "Today" : `${d} days`}</td>
                <td>{r.budgetMin || r.budgetMax ? `${inr(r.budgetMin) || "—"} - ${inr(r.budgetMax) || "—"}` : <span className="muted">Not Available</span>}</td><td>{by}</td><td>{loc ?? <span className="muted">Not Available</span>}</td>
                <td><Link className="btn sm kq-soft" href={`/hire/jobs/new?req=${r.id}`}>Start hiring</Link></td></tr>); })}
            {!reqs.length ? <tr><td colSpan={7} className="empty kq-none">No approved requisitions waiting to start</td></tr> : null}
          </tbody></table></div>
            {reqs.length > 3 ? <Link className="kq-more" href={qs({ reqs: sp.reqs === "all" ? "" : "all" })}>{sp.reqs === "all" ? "View less" : `View more (${reqs.length - 3})`}</Link> : null}</section>
        </>
      ) : null}
      <Head title={<>{LABEL[status]} ({list.length}) <Drop left label="Choose which jobs to show" cls="kq-dd" btn={<Caret />}>{Object.entries(LABEL).map(([k, l]) => <Link key={k} role="menuitem" href={qs({ status: k === "active" ? "" : k })} className={k === status ? "on" : ""}>{l}</Link>)}</Drop></>} sub="Here you can find all the jobs of this organisation.">
        <Link href={qs({ priority: sp.priority ? "" : "1" })} className={`kq-tog ${sp.priority ? "on" : ""}`} role="switch" aria-checked={!!sp.priority}><i />Show only priority</Link>
        <div className="kj-view">
          <Link href={qs({ view: "" })} className={table ? "" : "on"} aria-label="Card view" data-tip="Card view"><Ico d="M3 5h7v6H3zM14 5h7v6h-7zM3 14h7v6H3zM14 14h7v6h-7z" /></Link>
          <Link href={qs({ view: "list" })} className={table ? "on" : ""} aria-label="List view" data-tip="List view"><Ico d="M9 6h12M9 12h12M9 18h12M3.500 6H5M3.500 12H5M3.500 18H5" /></Link>
        </div>
        {admin ? <Link className="btn pri" href="/hire/jobs/new">+ Create Job</Link> : null}
      </Head>
      <div className="card kq-filters">
        <div className="kq-sel">
          <QuerySelect name="dept" label="Department" allLabel="Department" options={opt(mine.map((j) => [j.j.departmentId, j.dept]))} />
          <QuerySelect name="status" label="Status" allLabel="Status" options={["open", "on_hold", "filled", "closed", "all"].map((k) => ({ value: k, label: k === "all" ? "All" : JOB_STATUS[k][0] }))} />
          <QuerySelect name="hm" label="Hiring Manager" allLabel="Hiring Manager" options={opt(mine.map((j) => [j.j.hiringManagerId, j.hm]))} />
          <QuerySelect name="rec" label="Recruiter" allLabel="Recruiter" options={opt(mine.map((j) => [j.j.recruiterId, j.rec]))} />
          <QuerySelect name="loc" label="Location" allLabel="Location" options={opt(mine.map((j) => [j.j.locationId, j.loc]))} />
        </div>
        <QuerySearch placeholder="Search for jobs by title, department, job id" />
      </div>
      {table ? (
        <section className="card scroll-x"><table className="grid"><thead><tr><th>Job title</th><th>Department</th><th>Location</th><th>Candidates</th><th>Hired</th><th>Target date</th><th>Visibility</th><th>Status</th></tr></thead><tbody>
          {list.map((j) => <tr key={j.j.id}><td><Link className="hk-link" href={`/hire/jobs/${j.j.id}`}>{j.j.title}</Link><div className="muted small">{j.j.code}{j.j.priority ? " · Priority" : ""}</div></td><td>{j.dept ?? "Not Specified"}</td><td>{j.loc ?? "—"}</td><td>{j.active}</td><td>{j.hired}/{j.j.openings}</td>
            <td className={late(j) ? "neg" : ""}>{j.j.targetDate ? fD(j.j.targetDate) : "NA"}</td><td><span className={`kq-dot ${j.j.visibility}`}>{VISIBILITY[j.j.visibility][0]}</span></td><td>{JOB_STATUS[j.j.status][0]}</td></tr>)}
          {!list.length ? <tr><td colSpan={8} className="empty kq-none">No jobs found</td></tr> : null}</tbody></table></section>
      ) : (
        <div className="kq-jobs">
          {list.map((j) => {
            const team = [...new Set([j.rec, j.hm].filter(Boolean) as string[])];
            return (
              <Link key={j.j.id} href={`/hire/jobs/${j.j.id}`} className="card kq-job">
                <div className="kq-jt"><b>{j.j.title}</b><span>{j.j.visibility === "confidential" ? <i data-tip="Confidential"><Ico c="#8a90a0" d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3" /></i> : null}{j.j.priority ? <i className="pr" data-tip="Priority">!</i> : null}</span></div>
                <p>{[j.dept, j.loc].filter(Boolean).map((x, i) => <span key={i}>{i ? <em>|</em> : null}{x}</span>)}{!j.dept && !j.loc ? j.j.code : null}</p>
                <div className="kq-jn"><span data-tip="Active candidates"><Ico d={PEOPLE} />{j.active}</span><span data-tip="Hired / openings"><Ico c="#7ea65a" d={TICK} />{j.hired}/{j.j.openings}</span>
                  <span className={late(j) ? "neg" : ""} data-tip="Target hiring date"><Ico d={CAL} />{late(j) ? `Overdue by ${days(j.j.targetDate!, today)} days` : j.j.targetDate ? fD(j.j.targetDate) : "NA"}</span>
                  <span className="kq-av">{team.map((n) => <Avatar key={n} name={n} size="sm" />)}</span></div>
                <div className="kq-jf"><span>{j.fresh} new candidates</span><span>{j.archived} archived</span><span className={`kq-dot ${j.j.visibility}`}>{j.j.status === "open" ? VISIBILITY[j.j.visibility][0] : JOB_STATUS[j.j.status][0]}</span></div>
              </Link>
            );
          })}
          {!list.length ? <div className="card empty kq-none">{admin ? "No jobs found" : "You're not on the hiring team for any job."}</div> : null}
        </div>
      )}
    </>
  );
}
