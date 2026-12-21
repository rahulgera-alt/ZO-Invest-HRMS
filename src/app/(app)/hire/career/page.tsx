import Link from "next/link";
import { eq } from "drizzle-orm";
import { t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { listJobs } from "@/lib/hire";

export const metadata = { title: "Hire · Career site" };

export default async function CareerAdmin() {
  await requirePeopleAdmin();
  const jobs = await listJobs(eq(t.jobs.status, "open"));
  const online = jobs.filter((j) => j.j.visibility === "online");
  return (
    <>
      <div className="ta-head"><h2>Career site</h2><div className="ta-head-r"><a className="btn pri" href="/careers" target="_blank" rel="noreferrer">Open career page ↗</a></div></div>
      <p className="muted">Jobs set to <b>Online</b> are listed on the public career page at <code>/careers</code>. Applicants give DPDP consent and a resume, land in the job&apos;s first stage with source “Career site”, and duplicates are flagged.</p>
      <section className="card scroll-x" style={{ marginTop: 12 }}><table className="grid"><thead><tr><th>Job</th><th>Public link</th><th>Applicants from the site</th></tr></thead><tbody>
        {online.map((j) => <tr key={j.j.id}><td><Link href={`/hire/jobs/${j.j.id}`}>{j.j.title}</Link><div className="muted small">{j.j.code}</div></td><td><a href={`/careers/${j.j.id}`} target="_blank" rel="noreferrer">/careers/{j.j.id}</a></td><td>{j.total}</td></tr>)}
        {!online.length ? <tr><td colSpan={3} className="empty">No jobs are online. Set a job&apos;s visibility to Online to list it.</td></tr> : null}
      </tbody></table></section>
    </>
  );
}
