import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { isHireAdmin, listApplications, listJobs, msNow } from "@/lib/hire";
import { HIRED, inr } from "@/lib/hire-rules";
import { todayIST } from "@/lib/dates";
import { fD, MON } from "@/lib/fmt";

export const metadata = { title: "Hire · Dashboard" };

const OFFER_TABS = [
  { key: "pending", label: "Pending Offers", stages: ["offer_released"], empty: "List of offers pending for acceptance will be shown here" },
  { key: "accepted", label: "Accepted Offers", stages: ["offer_accepted"], empty: "Offers your candidates accepted will be shown here" },
  { key: "rejected", label: "Rejected Offers", stages: ["offer_declined"], empty: "Offers your candidates declined will be shown here" },
  { key: "hires", label: "New Hires", stages: ["hired"], empty: "Candidates who joined will be shown here" },
] as const;
const DAY = 86400000;

function Tile({ label, tip, value, period, href: h, bad }: { label: string; tip: string; value: string | number | null; period?: string; href?: string; bad?: boolean }) {
  const body = (<><div className="hk-h"><span>{label}</span><span className="info" data-tip={tip} aria-label={tip}>i</span></div>
    <div className="hk-v"><b className={value == null ? "na" : bad ? "bad" : ""}>{value ?? "N/A"}</b>{period ? <small>({period})</small> : null}</div></>);
  return h ? <Link href={h} className="card hk">{body}</Link> : <div className="card hk">{body}</div>;
}

/** Keka's Hire › Home › Dashboard: hiring health, five metric tiles, departments, offers, recruiters, time to hire, sources. */
export default async function HireHome({ searchParams }: { searchParams: Promise<{ offers?: string; depts?: string; tth?: string }> }) {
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
  const now = msNow();
  const since = (days: number) => now - days * DAY;
  const open = jobs.filter((j) => j.j.status === "open" || j.j.status === "on_hold");
  const toFill = open.reduce((s, j) => s + Math.max(0, j.j.openings - j.hired), 0);
  const hiredIn = (days: number) => apps.filter((x) => x.a.stage === HIRED && x.a.hiredAt && x.a.hiredAt.getTime() > since(days));
  const hires12 = hiredIn(365);
  const overdue = open.filter((j) => j.j.targetDate && j.j.targetDate < today).reduce((s, j) => s + Math.max(0, j.j.openings - j.hired), 0);

  // Tiles use Keka's windows: offers and pending review over 3 months, source-to-hire and time to hire over 6.
  const decided3 = cands.filter((x) => ["offer_accepted", "hired", "offer_declined"].includes(x.c.stage) && x.c.offerReleasedAt && x.c.offerReleasedAt.getTime() > since(91));
  const accepted3 = decided3.filter((x) => x.c.stage !== "offer_declined").length;
  const apps6 = apps.filter((x) => x.a.createdAt.getTime() > since(182));
  const hires6 = hiredIn(182);
  const days6 = hires6.map((x) => (x.a.hiredAt!.getTime() - x.a.createdAt.getTime()) / DAY);
  const firstStage = new Map(jobs.map((j) => [j.j.id, j.j.stages[0]]));
  const review3 = apps.filter((x) => x.a.stage === firstStage.get(x.a.jobId) && x.a.createdAt.getTime() > since(91) && x.a.source !== "Added by recruiter");
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : null);

  const depts = new Map<string, { id: number | null; jobs: number; positions: number; hired: number }>();
  for (const j of jobs) {
    if (j.j.status === "closed") continue;
    const k = j.dept ?? "Not Specified";
    const d = depts.get(k) ?? { id: j.j.departmentId, jobs: 0, positions: 0, hired: 0 };
    d.jobs++; d.positions += j.j.openings; d.hired += j.hired; depts.set(k, d);
  }
  const deptRows = [...depts.entries()].sort((a, b) => b[1].jobs - a[1].jobs);
  const showAllDepts = sp.depts === "all";

  const recent = apps.filter((x) => x.a.createdAt.getTime() > since(365));
  const interviewed = new Set(ivs.map((x) => x.a));
  const sources = new Map<string, { n: number; iv: number; hired: number }>();
  for (const x of recent) { const s = sources.get(x.a.source) ?? { n: 0, iv: 0, hired: 0 }; s.n++; if (interviewed.has(x.a.id)) s.iv++; if (x.a.stage === HIRED) s.hired++; sources.set(x.a.source, s); }
  const name = new Map(people.map((p) => [p.id, p.name]));
  const recs = new Map<number, { added: number; iv: number; pre: number; hired: number }>();
  for (const x of recent) {
    if (!x.a.ownerId) continue;
    const r = recs.get(x.a.ownerId) ?? { added: 0, iv: 0, pre: 0, hired: 0 };
    r.added++; if (interviewed.has(x.a.id)) r.iv++; if (x.a.candidateId) r.pre++; if (x.a.stage === HIRED) r.hired++; recs.set(x.a.ownerId, r);
  }

  const span = sp.tth === "12" ? 12 : 6;
  const months = Array.from({ length: span }, (_, i) => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - (span - 1) + i); return d.toISOString().slice(0, 7); });
  const perMonth = months.map((m) => { const l = apps.filter((x) => x.a.stage === HIRED && x.a.hiredAt?.toISOString().slice(0, 7) === m).map((x) => (x.a.hiredAt!.getTime() - x.a.createdAt.getTime()) / DAY); return { m, n: l.length, avg: l.length ? Math.round(l.reduce((s, x) => s + x, 0) / l.length) : 0 }; });
  const maxAvg = Math.max(1, ...perMonth.map((x) => x.avg));

  const tab = OFFER_TABS.find((x) => x.key === sp.offers) ?? OFFER_TABS[0];
  const inTab = (x: (typeof OFFER_TABS)[number]) => cands.filter((c) => (x.stages as readonly string[]).includes(c.c.stage));
  const offers = inTab(tab);
  const href = (p: Record<string, string | undefined>) => { const q = new URLSearchParams(Object.entries({ offers: sp.offers, depts: sp.depts, tth: sp.tth, ...p }).filter(([, x]) => x) as [string, string][]).toString(); return q ? `/hire?${q}` : "/hire"; };
  const csv = "/api/export/report?key=hire-time-to-hire";

  return (
    <>
      <h2 className="hk-title">Explore, evaluate, and elevate your team with Hire</h2>
      <section className="card hk-health">
        <div><h3>Hiring health</h3><Link href="/hire/jobs" className="hk-link">{toFill} position{toFill === 1 ? "" : "s"}</Link> <span className="muted">to be hired</span></div>
        <div className="hk-prog">
          <div className="hr-bar" role="img" aria-label={`${hires12.length} of ${hires12.length + toFill} hired in the last 12 months`}><i style={{ width: `${hires12.length + toFill ? (hires12.length / (hires12.length + toFill)) * 100 : 0}%` }} /></div>
          <span>{hires12.length} of {hires12.length + toFill} Hired in last 12 months</span>
        </div>
      </section>

      <div className="hk-tiles">
        <Tile label="Offer acceptance rate" tip="Offers accepted out of offers accepted or declined, for offers released in the last 3 months" value={pct(accepted3, decided3.length)} period="Last 3 months" />
        <Tile label="Positions overdue" tip="Unfilled openings on open jobs whose target hire date has passed" value={overdue} href="/hire/jobs?overdue=1" bad={overdue > 0} />
        <Tile label="Source to hire %" tip="Hires out of all candidates added in the last 6 months" value={pct(hires6.length, apps6.length)} period="Last 6 months" />
        <Tile label="Time to hire" tip="Average days from a candidate being added to being hired, for hires in the last 6 months" value={days6.length ? `${Math.round(days6.reduce((s, x) => s + x, 0) / days6.length)} days` : null} period="Last 6 months" />
        <Tile label="Pending review" tip="Applicants from the career site, referrals and internal jobs still in the first stage, added in the last 3 months" value={review3.length || null} period="Last 3 months" href="/hire/candidates?tab=all&review=1" />
      </div>

      <div className="hk-row">
        <section className="card">
          <div className="hk-ch"><h3>Departments <span className="info" data-tip="Open and on-hold jobs per department, with positions hired against openings">i</span></h3></div>
          <table className="grid hk-dept"><thead><tr><th>Name</th><th>Jobs</th><th>Positions hired</th></tr></thead><tbody>
            {(showAllDepts ? deptRows : deptRows.slice(0, 5)).map(([k, d]) => (
              <tr key={k}><td>{d.id ? <Link href={`/hire/jobs?dept=${d.id}&status=all`}>{k}</Link> : <Link href="/hire/jobs?status=all">{k}</Link>}</td><td>{d.jobs}</td>
                <td><div className="hk-pos"><div className="hr-bar"><i style={{ width: `${d.positions ? (d.hired / d.positions) * 100 : 0}%` }} /></div><span>{d.hired} of {d.positions}</span></div></td></tr>
            ))}
            {!deptRows.length ? <tr><td colSpan={3} className="empty">No data at the moment!<br />Departments appear once you create jobs.</td></tr> : null}
          </tbody></table>
          {deptRows.length > 5 ? <div className="hk-more"><Link href={href({ depts: showAllDepts ? undefined : "all" })}>{showAllDepts ? "View less" : "View more"}</Link></div> : null}
        </section>

        <section className="card">
          <div className="hk-tabs" role="tablist">{OFFER_TABS.map((x) => <Link key={x.key} role="tab" aria-selected={x.key === tab.key} href={href({ offers: x.key })} className={x.key === tab.key ? "on" : ""}>{x.label} ({inTab(x).length})</Link>)}</div>
          {offers.length ? (
            <div className="scroll-x"><table className="grid"><thead><tr><th>Candidate</th><th>Job</th><th>CTC</th><th>{tab.key === "hires" ? "Joined" : "Joining"}</th><th>Released</th></tr></thead><tbody>
              {offers.map(({ c, job, code }) => <tr key={c.id}><td><Link href={c.employeeId ? `/people/${c.employeeId}` : `/org/onboarding/candidates/${c.id}`}><b>{c.firstName} {c.lastName}</b></Link><div className="muted small">{c.email}</div></td><td>{job}<div className="muted small">{code}</div></td><td>{inr(c.offer?.ctc) || "—"}</td><td>{c.offer?.joiningDate ? fD(c.offer.joiningDate) : "—"}</td><td>{c.offerReleasedAt ? fD(c.offerReleasedAt.toISOString().slice(0, 10)) : "—"}</td></tr>)}
            </tbody></table></div>
          ) : <div className="hk-empty"><b>No data at the moment!</b><span>{tab.empty}</span></div>}
        </section>
      </div>

      <div className="hk-row">
        <section className="card">
          <div className="hk-ch"><h3>Recruiter performance <span className="info" data-tip="Candidates each recruiter owns, added in the last 12 months">i</span></h3></div>
          <table className="grid"><thead><tr><th>Recruiter</th><th>Candidates</th><th>Interviewed</th><th>Preboarding</th><th>Hired</th></tr></thead><tbody>
            {[...recs.entries()].sort((a, b) => b[1].added - a[1].added).map(([id, r]) => <tr key={id}><td>{name.get(id) ?? "—"}</td><td>{r.added}</td><td>{r.iv}</td><td>{r.pre}</td><td>{r.hired}</td></tr>)}
            {!recs.size ? <tr><td colSpan={5} className="empty">No data at the moment!<br />Recruiter activity shows here once candidates are added.</td></tr> : null}
          </tbody></table>
        </section>

        <section className="card">
          <div className="hk-ch"><h3>Time to hire <span className="info" data-tip="Average days from a candidate being added to being hired, by the month they were hired">i</span></h3>
            <div className="hk-acts">
              <div className="seg">{[6, 12].map((n) => <Link key={n} href={href({ tth: n === 6 ? undefined : "12" })} className={`btn sm ${span === n ? "pri" : "out"}`} style={{ borderRadius: 0 }}>{n} months</Link>)}</div>
              <a className="iconbtn sm" href={csv} aria-label="Download time to hire (CSV)" data-tip="Download CSV"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" /></svg></a>
            </div></div>
          <div className="ex-chart hk-chart" role="img" aria-label="Average days to hire per month">
            {perMonth.map((x) => <div key={x.m} className="col"><div className="bars">{x.n ? <em>{x.avg}d</em> : null}<div className="bar k" style={{ height: `${Math.max(2, (x.avg / maxAvg) * 110)}px` }} data-tip={x.n ? `${x.avg} days · ${x.n} hire${x.n === 1 ? "" : "s"}` : "No hires"} /></div><small>{MON[Number(x.m.slice(5)) - 1]}</small></div>)}
          </div>
        </section>
      </div>

      <section className="card hk-sources">
        <div className="hk-ch"><h3>Recruitment sources efficiency <span className="info" data-tip="Candidates added in the last 12 months by source, and how many reached interview and hire">i</span></h3></div>
        <div className="scroll-x"><table className="grid"><thead><tr><th>Source</th><th>Candidates</th><th>Interviewed</th><th>Hired</th><th>Source to hire %</th></tr></thead><tbody>
          {[...sources.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, s]) => <tr key={k}><td>{k}</td><td>{s.n}</td><td>{s.iv}</td><td>{s.hired}</td><td>{pct(s.hired, s.n)}</td></tr>)}
          {!sources.size ? <tr><td colSpan={5} className="empty">No data at the moment!<br />Sources show here once candidates come in.</td></tr> : null}
        </tbody></table></div>
      </section>
    </>
  );
}
