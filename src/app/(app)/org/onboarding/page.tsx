import Link from "next/link";
import { listCandidates } from "@/lib/onboarding";
import { listJobs } from "@/lib/hire";
import { STAGE } from "@/lib/onboarding-rules";
import { fD } from "@/lib/fmt";
import { Avatar } from "@/components/ui";
import { QuerySearch, QuerySelect } from "@/components/time/dash-filters";
import { CandidateButton } from "@/components/onboarding/onb-ui";
import { onbLookups } from "./lk";

export const metadata = { title: "Onboarding · Preboarding" };

const FLOW = ["Add candidate", "Collect documents", "Verify documents", "Release offer", "Offer accepted", "Add as employee"];

export default async function Preboarding({ searchParams }: { searchParams: Promise<{ stage?: string; q?: string }> }) {
  const sp = await searchParams;
  const [rows, lk, jobs] = await Promise.all([listCandidates(), onbLookups(), listJobs()]);
  const code = new Map(jobs.map((j) => [j.j.id, j.j.code]));
  const show = sp.stage === "archived" ? ["archived", "offer_declined"] : sp.stage === "hired" ? ["hired"] : sp.stage ? [sp.stage] : ["preboarding", "offer_released", "offer_accepted"];
  const q = (sp.q ?? "").toLowerCase();
  const list = rows.filter(({ c }) => show.includes(c.stage) && (!q || `${c.firstName} ${c.lastName} ${c.email} ${c.designation ?? ""}`.toLowerCase().includes(q)));
  return (
    <>
      <div className="ta-head"><h2>Preboarding</h2>
        <div className="ta-head-r">
          <QuerySelect name="stage" label="Stage" allLabel="Active candidates" options={[{ value: "preboarding", label: "Preboarding" }, { value: "offer_released", label: "Offer released" }, { value: "offer_accepted", label: "Offer accepted" }, { value: "hired", label: "Hired" }, { value: "archived", label: "Archived / declined" }]} />
          <QuerySearch placeholder="Search candidate" />
          <CandidateButton lk={lk} />
        </div></div>
      <div className="onb-flow">{FLOW.map((s, i) => <span key={s}><b>{i + 1}</b>{s}</span>)}</div>
      <section className="card scroll-x">
        <table className="grid">
          <thead><tr><th>Candidate</th><th>Job</th><th>Joining date</th><th>Documents</th><th>Stage</th><th /></tr></thead>
          <tbody>
            {list.map(({ c, dept, loc }) => {
              const req = c.docs.filter((d) => d.required);
              const [l, cls] = STAGE[c.stage];
              return (
                <tr key={c.id}>
                  <td><Link href={`/org/onboarding/candidates/${c.id}`} className="person"><Avatar name={`${c.firstName} ${c.lastName}`} size="sm" /><span><b>{c.firstName} {c.lastName}</b><small>{c.email}</small></span></Link>{c.jobId ? <span className="pill pri sm" title="Came through Hire">From Hire · {code.get(c.jobId)}</span> : null}</td>
                  <td>{c.designation ?? "—"}<div className="muted small">{[dept, loc].filter(Boolean).join(" · ")}</div></td>
                  <td>{c.offer?.joiningDate ?? c.joiningDate ? fD((c.offer?.joiningDate ?? c.joiningDate)!) : "—"}</td>
                  <td>{req.filter((d) => d.status === "verified").length}/{req.length} verified<div className="muted small">{c.docs.filter((d) => d.fileId).length} uploaded</div></td>
                  <td><span className={`pill ${cls}`}>{l}</span></td>
                  <td><Link className="btn out sm" href={`/org/onboarding/candidates/${c.id}`}>Open</Link></td>
                </tr>
              );
            })}
            {!list.length ? <tr><td colSpan={6} className="empty">No candidates here. Add a candidate to start preboarding.</td></tr> : null}
          </tbody>
        </table>
      </section>
    </>
  );
}
