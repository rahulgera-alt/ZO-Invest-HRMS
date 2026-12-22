import Link from "next/link";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { listApplications, listJobs, msNow } from "@/lib/hire";
import { JOB_STATUS, VISIBILITY } from "@/lib/hire-rules";
import { fD, MON } from "@/lib/fmt";
import { Head } from "@/components/hire/parts";
import { QuerySelect } from "@/components/time/dash-filters";

export const metadata = { title: "Hire · Career site" };
const DAY = 86400000;
const iso = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Keka's Career site: the page's status and link, applications, published jobs and a daily chart. */
export default async function CareerAdmin({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  await requirePeopleAdmin();
  const n = Number((await searchParams).d) === 30 ? 30 : 7;
  const [jobs, apps] = await Promise.all([listJobs(), listApplications()]);
  const online = jobs.filter((j) => j.j.status === "open" && j.j.visibility === "online");
  const site = apps.filter((x) => x.a.source === "Career site");
  const now = msNow();
  const week = site.filter((x) => x.a.createdAt.getTime() > now - 7 * DAY).length;
  const days = Array.from({ length: n }, (_, i) => iso(new Date(now - (n - 1 - i) * DAY)));
  const count = days.map((d) => site.filter((x) => iso(x.a.createdAt) === d).length);
  const top = Math.max(5, ...count);
  const from = new Map<number, number>();
  for (const x of site) from.set(x.a.jobId, (from.get(x.a.jobId) ?? 0) + 1);
  return (
    <>
      <Head title="Career site" />
      <section className="card kq-site"><div><b>ZOInvest</b><span>/careers</span></div><span className={`kq-on ${online.length ? "" : "off"}`}>{online.length ? "Online" : "No jobs online"}</span><a className="btn pri" href="/careers" target="_blank" rel="noreferrer">Open career site</a></section>
      <div className="kq-cs">
        <div>
          <section className="card kq-num"><h3>Applications</h3><p><b>{week}</b> this week</p></section>
          <section className="card kq-num"><h3>Published jobs</h3><small>Manage the visibility of jobs in this career site.</small><div><p><b>{online.length}</b> Jobs Published</p><a className="hk-link" href="#jobs">Manage Jobs</a></div></section>
        </div>
        <section className="card kq-ana"><div className="kq-head"><div><h3>Analytics</h3></div><QuerySelect name="d" label="Period" allLabel="Last 7 days" options={[{ value: "30", label: "Last 30 days" }]} /></div>
          <div className="kq-bars" role="img" aria-label={`Applications per day: ${days.map((d, i) => `${fD(d)} ${count[i]}`).join(", ")}`}>{days.map((d, i) => <div key={d} title={`${fD(d)}: ${count[i]} applied`}><em>{count[i] || ""}</em><i style={{ height: `${(count[i] / top) * 100}%` }} /><small>{n === 7 || i % 5 === 0 ? `${d.slice(8)} ${MON[Number(d.slice(5, 7)) - 1]}` : ""}</small></div>)}</div>
          <p className="kq-leg"><i />Applied</p></section>
      </div>
      <div id="jobs"><Head title="Manage jobs" sub="Only open jobs set to Online are listed on the career site. Change this in the job's Publish Options." /></div>
      <section className="card scroll-x"><table className="grid"><thead><tr><th>Job title</th><th>Visibility</th><th>Status</th><th>Applied from the site</th><th>Actions</th></tr></thead><tbody>
        {jobs.filter((j) => ["open", "on_hold"].includes(j.j.status)).map((j) => <tr key={j.j.id}><td><Link className="hk-link" href={`/hire/jobs/${j.j.id}`}>{j.j.title}</Link><div className="muted small">{j.j.code}</div></td><td><span className={`kq-dot ${j.j.visibility}`}>{VISIBILITY[j.j.visibility][0]}</span></td><td>{JOB_STATUS[j.j.status][0]}</td><td>{from.get(j.j.id) ?? 0}</td>
          <td><div className="row-acts"><Link className="btn out sm" href={`/hire/jobs/${j.j.id}?tab=publish`}>Publish Options</Link>{j.j.status === "open" && j.j.visibility === "online" ? <a className="btn out sm" href={`/careers/${j.j.id}`} target="_blank" rel="noreferrer">View page</a> : null}</div></td></tr>)}
        {!jobs.some((j) => ["open", "on_hold"].includes(j.j.status)) ? <tr><td colSpan={5} className="empty kq-none">No active jobs</td></tr> : null}
      </tbody></table></section>
    </>
  );
}
