import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { isHireAdmin, listApplications, listJobs, msNow } from "@/lib/hire";
import { HIRED, PREBOARDING, inr } from "@/lib/hire-rules";
import { todayIST } from "@/lib/dates";
import { fD, MON } from "@/lib/fmt";

export const metadata = { title: "Hire · Home" };

const OFFER_TABS = [
  { key: "pending", label: "Pending offers", stages: ["offer_released"] },
  { key: "accepted", label: "Accepted offers", stages: ["offer_accepted"] },
  { key: "rejected", label: "Rejected offers", stages: ["offer_declined"] },
  { key: "hires", label: "New hires", stages: ["hired"] },
] as const;

export default async function HireHome({ searchParams }: { searchParams: Promise<{ offers?: string }> }) {
  const v = await requireViewer();
  if (!isHireAdmin(v)) redirect("/hire/refer");
  const sp = await searchParams;
  const today = todayIST();
  const db = await getDb();
  const [jobs, apps, cands, ivs, people] = await Promise.all([
    listJobs(), listApplications(),
    db.select({ c: t.candidates, job: t.jobs.title, code: t.jobs.code }).from(t.candidates).innerJoin(t.jobs, eq(t.candidates.jobId, t.jobs.id)),
    db.select({ a: t.interviews.applicationId }).from(t.interviews),
    db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees),
  ]);
  const yearAgo = msNow() - 365 * 86400000;
  const open = jobs.filter((j) => j.j.status === "open" || j.j.status === "on_hold");
  const toFill = open.reduce((s, j) => s + Math.max(0, j.j.openings - j.hired), 0);
  const hires = apps.filter((x) => x.a.stage === HIRED && x.a.hiredAt && x.a.hiredAt.getTime() > yearAgo);
  const overdue = open.filter((j) => j.j.targetDate && j.j.targetDate < today).reduce((s, j) => s + Math.max(0, j.j.openings - j.hired), 0);
  const decided = cands.filter((x) => ["offer_accepted", "hired", "offer_declined"].includes(x.c.stage) && x.c.offer);
  const accepted = decided.filter((x) => x.c.stage !== "offer_declined").length;
  const recent = apps.filter((x) => x.a.createdAt.getTime() > yearAgo);
  const tth = hires.map((x) => (x.a.hiredAt!.getTime() - x.a.createdAt.getTime()) / 86400000);
  const avgTth = tth.length ? Math.round(tth.reduce((s, x) => s + x, 0) / tth.length) : null;
  const firstStage = new Map(jobs.map((j) => [j.j.id, j.j.stages[0]]));
  const pendingReview = apps.filter((x) => x.a.stage === firstStage.get(x.a.jobId)).length;

  const depts = new Map<string, { jobs: number; positions: number; hired: number }>();
  for (const j of jobs) { const k = j.dept ?? "No department"; const d = depts.get(k) ?? { jobs: 0, positions: 0, hired: 0 }; if (j.j.status !== "closed") d.jobs++; d.positions += j.j.openings; d.hired += j.hired; depts.set(k, d); }
  const interviewed = new Set(ivs.map((x) => x.a));
  const sources = new Map<string, { n: number; iv: number; hired: number }>();
  for (const x of recent) { const s = sources.get(x.a.source) ?? { n: 0, iv: 0, hired: 0 }; s.n++; if (interviewed.has(x.a.id)) s.iv++; if (x.a.stage === HIRED) s.hired++; sources.set(x.a.source, s); }
  const name = new Map(people.map((p) => [p.id, p.name]));
  const recs = new Map<number, { added: number; pre: number; hired: number }>();
  for (const x of recent) { if (!x.a.ownerId) continue; const r = recs.get(x.a.ownerId) ?? { added: 0, pre: 0, hired: 0 }; r.added++; if (x.a.candidateId) r.pre++; if (x.a.stage === HIRED) r.hired++; recs.set(x.a.ownerId, r); }
  // Time to hire per month (last 6 months, by hire month).
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 5 + i); return d.toISOString().slice(0, 7); });
  const perMonth = months.map((m) => { const l = hires.filter((x) => x.a.hiredAt!.toISOString().slice(0, 7) === m).map((x) => (x.a.hiredAt!.getTime() - x.a.createdAt.getTime()) / 86400000); return { m, n: l.length, avg: l.length ? Math.round(l.reduce((s, x) => s + x, 0) / l.length) : 0 }; });
  const maxAvg = Math.max(1, ...perMonth.map((x) => x.avg));
  const tab = OFFER_TABS.find((x) => x.key === sp.offers) ?? OFFER_TABS[0];
  const offers = cands.filter((x) => (tab.stages as readonly string[]).includes(x.c.stage));
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

  return (
    <>
      <div className="ta-head"><h2>Hire</h2><div className="ta-head-r"><Link className="btn out" href="/hire/requisitions">Requisitions</Link><Link className="btn pri" href="/hire/jobs/new">+ Create Job</Link></div></div>
      <div className="cols g2">
        <section className="card">
          <div className="card-h"><h3>Hiring health</h3></div>
          <div className="hr-health"><div><b>{toFill}</b><span>positions still to fill</span></div><div><b>{hires.length}</b><span>hires in the last 12 months</span></div></div>
          <div className="hr-bar" role="img" aria-label={`${hires.length} hired of ${hires.length + toFill}`}><i style={{ width: pct(hires.length, hires.length + toFill).replace("—", "0%") }} /></div>
        </section>
        <section className="card">
          <div className="card-h"><h3>Time to hire</h3><span className="muted small">Average days from application to hire, by month</span></div>
          <div className="ex-chart" role="img" aria-label="Average days to hire per month">
            {perMonth.map((x) => <div key={x.m} className="col"><div className="bars"><div className="bar k" style={{ height: `${(x.avg / maxAvg) * 110}px` }} data-tip={`${x.avg} days · ${x.n} hire${x.n === 1 ? "" : "s"}`} /></div><small>{MON[Number(x.m.slice(5)) - 1]}</small></div>)}
          </div>
        </section>
      </div>
      <div className="ex-kpis" style={{ marginTop: 16 }}>
        <div className="card ex-kpi" data-tip="Accepted ÷ (accepted + declined) offers from Hire"><span>Offer acceptance rate</span><b>{pct(accepted, decided.length)}</b></div>
        <Link href="/hire/jobs?overdue=1" className="card ex-kpi"><span>Positions overdue</span><b style={overdue ? { color: "var(--bad)" } : undefined}>{overdue}</b></Link>
        <div className="card ex-kpi" data-tip="Hires ÷ applications in the last 12 months"><span>Source to hire</span><b>{pct(hires.length, recent.length)}</b></div>
        <div className="card ex-kpi"><span>Time to hire</span><b>{avgTth == null ? "—" : `${avgTth} d`}</b></div>
        <Link href="/hire/candidates?tab=all&review=1" className="card ex-kpi"><span>Pending review</span><b>{pendingReview}</b></Link>
      </div>
      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-h"><h3>Offers</h3>
          <div className="seg">{OFFER_TABS.map((x) => <Link key={x.key} href={`/hire?offers=${x.key}`} className={`btn sm ${x.key === tab.key ? "pri" : "out"}`} style={{ borderRadius: 0 }}>{x.label} ({cands.filter((c) => (x.stages as readonly string[]).includes(c.c.stage)).length})</Link>)}</div></div>
        <div className="scroll-x"><table className="grid"><thead><tr><th>Candidate</th><th>Job</th><th>CTC</th><th>Joining</th><th>Released</th><th /></tr></thead><tbody>
          {offers.map(({ c, job, code }) => <tr key={c.id}><td><b>{c.firstName} {c.lastName}</b><div className="muted small">{c.email}</div></td><td>{job}<div className="muted small">{code}</div></td><td>{inr(c.offer?.ctc) || "—"}</td><td>{c.offer?.joiningDate ? fD(c.offer.joiningDate) : "—"}</td><td>{c.offerReleasedAt ? fD(c.offerReleasedAt.toISOString().slice(0, 10)) : "—"}</td><td><Link href={c.employeeId ? `/people/${c.employeeId}` : `/org/onboarding/candidates/${c.id}`}>Open</Link></td></tr>)}
          {!offers.length ? <tr><td colSpan={6} className="empty">Nothing here yet. Offers are made in Preboarding.</td></tr> : null}
        </tbody></table></div>
      </section>
      <div className="cols g2" style={{ marginTop: 16 }}>
        <section className="card"><div className="card-h"><h3>Departments</h3></div>
          <table className="grid"><thead><tr><th>Department</th><th>Open jobs</th><th>Positions</th><th>Hired</th></tr></thead><tbody>
            {[...depts.entries()].map(([k, d]) => <tr key={k}><td>{k}</td><td>{d.jobs}</td><td>{d.positions}</td><td>{d.hired}</td></tr>)}
            {!depts.size ? <tr><td colSpan={4} className="empty">No jobs yet.</td></tr> : null}</tbody></table></section>
        <section className="card"><div className="card-h"><h3>Recruitment sources efficiency</h3><span className="muted small">Last 12 months</span></div>
          <table className="grid"><thead><tr><th>Source</th><th>Applicants</th><th>Interviewed</th><th>Hired</th><th>Hire rate</th></tr></thead><tbody>
            {[...sources.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, s]) => <tr key={k}><td>{k}</td><td>{s.n}</td><td>{s.iv}</td><td>{s.hired}</td><td>{pct(s.hired, s.n)}</td></tr>)}
            {!sources.size ? <tr><td colSpan={5} className="empty">No candidates yet.</td></tr> : null}</tbody></table></section>
      </div>
      <section className="card" style={{ marginTop: 16 }}><div className="card-h"><h3>Recruiter performance</h3><span className="muted small">Last 12 months</span></div>
        <table className="grid"><thead><tr><th>Recruiter</th><th>Candidates added</th><th>Moved to preboarding</th><th>Hired</th></tr></thead><tbody>
          {[...recs.entries()].map(([id, r]) => <tr key={id}><td>{name.get(id) ?? "—"}</td><td>{r.added}</td><td>{r.pre}</td><td>{r.hired}</td></tr>)}
          {!recs.size ? <tr><td colSpan={4} className="empty">No recruiter activity yet.</td></tr> : null}</tbody></table></section>
      <p className="muted small" style={{ marginTop: 10 }}>{PREBOARDING} hands candidates to Org → Onboarding, where offers are released and “Add as employee” completes the hire.</p>
    </>
  );
}

