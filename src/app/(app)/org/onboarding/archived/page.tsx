import Link from "next/link";
import { listCandidates } from "@/lib/onboarding";
import { STAGE } from "@/lib/onboarding-rules";
import { fD } from "@/lib/fmt";

export const metadata = { title: "Onboarding · Archived" };

/** Candidates who declined or were archived during preboarding. Restore from the candidate page. */
export default async function Archived() {
  const rows = (await listCandidates()).filter(({ c }) => c.stage === "archived" || c.stage === "offer_declined");
  return (
    <>
      <div className="ta-head"><h2>Archived candidates <span className="muted">({rows.length})</span></h2></div>
      <section className="card scroll-x"><table className="grid"><thead><tr><th>Candidate</th><th>Job</th><th>Outcome</th><th>Reason</th><th>Added</th><th /></tr></thead><tbody>
        {rows.map(({ c, dept }) => (
          <tr key={c.id}><td><b>{c.firstName} {c.lastName}</b><div className="muted small">{c.email}</div></td><td>{c.designation ?? "—"}<div className="muted small">{dept ?? ""}</div></td>
            <td><span className={`pill ${STAGE[c.stage][1]}`}>{STAGE[c.stage][0]}</span></td><td>{c.archiveReason ?? c.responseNote ?? "—"}</td><td>{fD(c.createdAt.toISOString().slice(0, 10))}</td>
            <td className="row-acts">{c.applicationId ? <Link className="btn out sm" href={`/hire/candidates/${c.applicationId}`}>Hire profile</Link> : null}<Link className="btn out sm" href={`/org/onboarding/candidates/${c.id}`}>Open</Link></td></tr>
        ))}
        {!rows.length ? <tr><td colSpan={6} className="empty">No archived candidates.</td></tr> : null}
      </tbody></table></section>
    </>
  );
}
