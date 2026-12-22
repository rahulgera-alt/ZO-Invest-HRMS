import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth/current";
import { getHireSettings, isHireAdmin, listApplications, msNow } from "@/lib/hire";
import { ARCHIVED, HIRED, PREBOARDING } from "@/lib/hire-rules";

export const metadata = { title: "Hire · Insights" };
const DAY = 86400000;

/** Home › Insights: the pipeline funnel, where candidates drop out and why, over a chosen window. */
export default async function Insights({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const v = await requireViewer();
  if (!isHireAdmin(v)) redirect("/hire/refer");
  const sp = await searchParams;
  const days = [30, 90, 180, 365].includes(Number(sp.d)) ? Number(sp.d) : 90;
  const [apps, s] = await Promise.all([listApplications(), getHireSettings()]);
  const from = msNow() - days * DAY;
  const win = apps.filter((x) => x.a.createdAt.getTime() > from);
  // Funnel: how many candidates reached each stage (or beyond). Archived candidates count up to the stage they left from is not stored, so they count at the start only.
  const flow = [...s.stages, PREBOARDING, HIRED];
  const rank = new Map(flow.map((st, i) => [st, i]));
  const funnel = flow.map((st, i) => ({ st, n: win.filter((x) => (rank.get(x.a.stage) ?? (x.a.stage === ARCHIVED ? -1 : 0)) >= i || (i === 0)).length }));
  const top = Math.max(1, funnel[0]?.n ?? 1);
  const reasons = new Map<string, number>();
  for (const x of win) if (x.a.stage === ARCHIVED) reasons.set(x.a.archiveReason ?? "No reason", (reasons.get(x.a.archiveReason ?? "No reason") ?? 0) + 1);
  const archived = [...reasons.values()].reduce((a, b) => a + b, 0);
  const tiles = [
    ["Candidates added", win.length], ["Active in pipeline", win.filter((x) => x.a.stage !== ARCHIVED && x.a.stage !== HIRED).length],
    ["Moved to preboarding", win.filter((x) => x.a.candidateId).length], ["Hired", win.filter((x) => x.a.stage === HIRED).length], ["Archived", archived],
  ] as const;
  return (
    <>
      <div className="ta-head"><h2>Insights</h2>
        <div className="seg">{[30, 90, 180, 365].map((n) => <a key={n} href={`/hire/insights?d=${n}`} className={`btn sm ${n === days ? "pri" : "out"}`} style={{ borderRadius: 0 }}>{n === 365 ? "12 months" : `${n} days`}</a>)}</div></div>
      <div className="hk-tiles">{tiles.map(([l, n]) => <div key={l} className="card hk"><div className="hk-h"><span>{l}</span></div><div className="hk-v"><b className={n ? "" : "na"}>{n || "N/A"}</b><small>(Last {days === 365 ? "12 months" : `${days} days`})</small></div></div>)}</div>
      <div className="hk-row">
        <section className="card"><div className="hk-ch"><h3>Hiring funnel <span className="info" data-tip="Candidates added in this window who reached each stage of the default hiring flow">i</span></h3></div>
          <div className="hk-funnel">{funnel.map((f) => <div key={f.st} className="hk-fr"><span>{f.st}</span><div className="hr-bar"><i style={{ width: `${(f.n / top) * 100}%`, background: "var(--pri)" }} /></div><b>{f.n}</b></div>)}</div>
        </section>
        <section className="card"><div className="hk-ch"><h3>Why candidates were archived</h3></div>
          <table className="grid"><thead><tr><th>Reason</th><th>Candidates</th><th>Share</th></tr></thead><tbody>
            {[...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([r, n]) => <tr key={r}><td>{r}</td><td>{n}</td><td>{Math.round((n / archived) * 100)}%</td></tr>)}
            {!reasons.size ? <tr><td colSpan={3} className="empty">No data at the moment!<br />Archive reasons show here once candidates are archived.</td></tr> : null}
          </tbody></table></section>
      </div>
    </>
  );
}
