import Link from "next/link";
import { listCandidates } from "@/lib/onboarding";
import { listJobs } from "@/lib/hire";
import { inr } from "@/lib/hire-rules";
import { STAGE } from "@/lib/onboarding-rules";
import { fD } from "@/lib/fmt";
import { QuerySelect } from "@/components/time/dash-filters";

export const metadata = { title: "Onboarding · Past offers" };
const ist = (d: Date | null) => (d ? fD(d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })) : "—");

/** Every offer released, whatever happened next. */
export default async function PastOffers({ searchParams }: { searchParams: Promise<{ st?: string }> }) {
  const sp = await searchParams;
  const [rows, jobs] = await Promise.all([listCandidates(), listJobs()]);
  const code = new Map(jobs.map((j) => [j.j.id, j.j.code]));
  const offers = rows.filter(({ c }) => c.offer && c.offerReleasedAt && (!sp.st || c.stage === sp.st)).sort((a, b) => b.c.offerReleasedAt!.getTime() - a.c.offerReleasedAt!.getTime());
  const all = rows.filter(({ c }) => c.offer && c.offerReleasedAt);
  const n = (s: string[]) => all.filter(({ c }) => s.includes(c.stage)).length;
  const decided = n(["offer_accepted", "hired", "offer_declined"]);
  return (
    <>
      <div className="ta-head"><h2>Past offers <span className="muted">({offers.length})</span></h2>
        <div className="ta-head-r"><QuerySelect name="st" label="Outcome" allLabel="All offers" options={[{ value: "offer_released", label: "Awaiting response" }, { value: "offer_accepted", label: "Accepted" }, { value: "hired", label: "Hired" }, { value: "offer_declined", label: "Declined" }, { value: "archived", label: "Archived" }]} /></div></div>
      <div className="ex-kpis">
        <div className="card ex-kpi"><span>Offers released</span><b>{all.length}</b></div>
        <div className="card ex-kpi"><span>Awaiting response</span><b>{n(["offer_released"])}</b></div>
        <div className="card ex-kpi"><span>Accepted or hired</span><b>{n(["offer_accepted", "hired"])}</b></div>
        <div className="card ex-kpi"><span>Declined</span><b>{n(["offer_declined"])}</b></div>
        <div className="card ex-kpi"><span>Acceptance rate</span><b>{decided ? `${Math.round((n(["offer_accepted", "hired"]) / decided) * 100)}%` : "—"}</b></div>
      </div>
      <section className="card scroll-x" style={{ marginTop: 16 }}><table className="grid"><thead><tr><th>Candidate</th><th>Job</th><th>CTC</th><th>Joining</th><th>Released</th><th>Response</th><th>Outcome</th><th /></tr></thead><tbody>
        {offers.map(({ c, dept }) => (
          <tr key={c.id}><td><b>{c.firstName} {c.lastName}</b><div className="muted small">{c.email}</div></td><td>{c.designation ?? "—"}<div className="muted small">{[dept, c.jobId ? code.get(c.jobId) : null].filter(Boolean).join(" · ")}</div></td>
            <td>{inr(c.offer!.ctc)}</td><td>{fD(c.offer!.joiningDate)}</td><td>{ist(c.offerReleasedAt)}</td><td>{ist(c.respondedAt)}{c.responseNote ? <div className="muted small">“{c.responseNote}”</div> : null}</td>
            <td><span className={`pill ${STAGE[c.stage][1]}`}>{STAGE[c.stage][0]}</span></td><td><Link className="btn out sm" href={`/org/onboarding/candidates/${c.id}`}>Open</Link></td></tr>
        ))}
        {!offers.length ? <tr><td colSpan={8} className="empty">No offers here yet.</td></tr> : null}
      </tbody></table></section>
    </>
  );
}
