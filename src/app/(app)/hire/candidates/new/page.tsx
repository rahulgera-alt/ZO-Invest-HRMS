import Link from "next/link";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth/current";
import { getHireSettings, isHireAdmin, listJobs } from "@/lib/hire";
import { AddCandidateButton } from "@/components/hire/hire-ui";

export const metadata = { title: "Hire · Add candidate" };

/** + New › Candidate: a candidate always belongs to a job, so pick the job first. */
export default async function NewCandidate() {
  const v = await requireViewer();
  if (!isHireAdmin(v)) redirect("/hire/refer");
  const [jobs, s] = await Promise.all([listJobs(), getHireSettings()]);
  const open = jobs.filter((j) => j.j.status === "open");
  return (
    <>
      <div className="ta-head"><h2>Add a candidate</h2></div>
      <p className="muted small" style={{ marginTop: -6 }}>Pick the job they are being considered for. They start in its first stage.</p>
      <section className="card scroll-x"><table className="grid"><thead><tr><th>Job</th><th>Location</th><th>Candidates</th><th>Hired</th><th /></tr></thead><tbody>
        {open.map((j) => <tr key={j.j.id}><td><Link href={`/hire/jobs/${j.j.id}`}><b>{j.j.title}</b></Link><div className="muted small">{j.j.code}{j.dept ? ` · ${j.dept}` : ""}</div></td><td>{j.loc ?? "—"}</td><td>{j.total}</td><td>{j.hired}/{j.j.openings}</td>
          <td className="row-acts"><AddCandidateButton jobId={j.j.id} sources={s.sources} label="+ Add here" /></td></tr>)}
        {!open.length ? <tr><td colSpan={5} className="empty">No open jobs. <Link href="/hire/jobs/new">Create a job</Link> first.</td></tr> : null}
      </tbody></table></section>
    </>
  );
}
