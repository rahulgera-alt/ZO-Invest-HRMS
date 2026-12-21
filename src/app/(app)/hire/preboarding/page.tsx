import Link from "next/link";
import { inr } from "@/lib/hire-rules";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { listCandidates } from "@/lib/onboarding";
import { listJobs } from "@/lib/hire";
import { STAGE } from "@/lib/onboarding-rules";
import { fD } from "@/lib/fmt";

export const metadata = { title: "Hire · Preboarding" };

/** Hire candidates who reached Preboarding. The record itself lives in Org → Onboarding → Preboarding. */
export default async function HirePreboarding() {
  await requirePeopleAdmin();
  const [cands, jobs] = await Promise.all([listCandidates(), listJobs()]);
  const job = new Map(jobs.map((j) => [j.j.id, j.j]));
  const rows = cands.filter((x) => x.c.jobId);
  const open = rows.filter((x) => !["hired", "archived"].includes(x.c.stage));
  const done = rows.filter((x) => ["hired", "archived"].includes(x.c.stage));
  const table = (list: typeof rows, empty: string) => (
    <section className="card scroll-x"><table className="grid"><thead><tr><th>Candidate</th><th>Job</th><th>Stage</th><th>Offer</th><th>Joining</th><th>Documents</th><th /></tr></thead><tbody>
      {list.map(({ c, dept }) => {
        const j = job.get(c.jobId!);
        const got = c.docs.filter((d) => d.fileId).length;
        return (
          <tr key={c.id}><td><b>{c.firstName} {c.lastName}</b><div className="muted small">{c.email}</div></td>
            <td>{j ? <Link href={`/hire/jobs/${j.id}`}>{j.title}</Link> : "—"}<div className="muted small">{j?.code} · {dept ?? "—"}</div></td>
            <td><span className={`pill ${STAGE[c.stage][1]}`}>{STAGE[c.stage][0]}</span></td><td>{inr(c.offer?.ctc) || "—"}</td><td>{c.offer?.joiningDate ? fD(c.offer.joiningDate) : c.joiningDate ? fD(c.joiningDate) : "—"}</td>
            <td>{c.docs.length ? `${got}/${c.docs.length}` : "—"}</td>
            <td className="row-acts">{c.applicationId ? <Link className="btn out sm" href={`/hire/candidates/${c.applicationId}`}>Hire profile</Link> : null}<Link className="btn pri sm" href={c.employeeId ? `/people/${c.employeeId}` : `/org/onboarding/candidates/${c.id}`}>{c.employeeId ? "Employee" : "Open"}</Link></td></tr>
        );
      })}
      {!list.length ? <tr><td colSpan={7} className="empty">{empty}</td></tr> : null}
    </tbody></table></section>
  );
  return (
    <>
      <div className="ta-head"><h2>Preboarding <span className="muted">({open.length})</span></h2><div className="ta-head-r"><Link className="btn out" href="/org/onboarding">Open in Org → Onboarding</Link></div></div>
      <div className="hr-how card">
        <ol>
          <li><b>Hire</b> moves a candidate to <b>Preboarding</b>. That creates the preboarding record in Org → Onboarding with the job title, department, location and hiring manager.</li>
          <li><b>Onboarding</b> releases the offer, collects documents, and runs background verification. Declines archive the Hire candidate with “Offer declined”.</li>
          <li><b>Add as employee</b> creates the employee and onboarding tasks. Hire marks the candidate <b>Hired</b>, and the job is filled once all openings are hired.</li>
        </ol>
      </div>
      {table(open, "No Hire candidates in preboarding. Move a candidate to Preboarding from their Hire profile.")}
      <h3 style={{ margin: "20px 0 8px" }}>Hired or archived</h3>
      {table(done, "Nobody yet.")}
    </>
  );
}
