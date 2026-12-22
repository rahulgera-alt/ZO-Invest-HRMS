import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth/current";
import { getHireSettings, isHireAdmin, listApplications, listJobs, msNow } from "@/lib/hire";
import { listCandidates } from "@/lib/onboarding";
import { ARCHIVED, HIRED, JOB_STATUS, PREBOARDING } from "@/lib/hire-rules";
import { fD } from "@/lib/fmt";
import { DashFilters } from "@/components/time/dash-filters";
import { Head, HireEmpty, SideList } from "@/components/hire/parts";

export const metadata = { title: "Hire · Insights" };
const DAY = 86400000;
const iso = (d: Date | number) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const MENU: [string, [string, string][]][] = [
  ["Sourcing efficiency", [["sources", "Applications from sources"], ["conversion", "Source to hire conversion"]]],
  ["Organization metrics", [["time", "Time to hire"], ["open", "Open positions"], ["hired", "Hired positions"], ["offers", "Offer acceptance rate"], ["funnel", "Recruitment funnel"], ["referrals", "Referrals"]]],
  ["Recruiter performance", [["effort", "Recruiter effort"], ["idle", "Jobs with no activity"]]],
  ["Candidates", [["reasons", "Candidates archived reasons"]]],
];
type View = { tip: string; head: string[]; rows: (string | number)[][]; bars?: [string, number][]; facts?: [string, string | number][] };

/** Keka's Insights: a menu of metrics, each with a chart, headline figures and a table. */
export default async function Insights({ searchParams }: { searchParams: Promise<{ m?: string; dept?: string; from?: string; to?: string }> }) {
  const v = await requireViewer();
  if (!isHireAdmin(v)) redirect("/hire/refer");
  const sp = await searchParams;
  const all = MENU.flatMap(([, x]) => x);
  const [m, title] = all.find(([k]) => k === sp.m) ?? all[0];
  const ok = (x?: string) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x)) ? x : null);
  const to = ok(sp.to) ?? iso(msNow());
  const from = ok(sp.from) ?? iso(msNow() - 90 * DAY);
  const [everyJob, everyApp, cands, s] = await Promise.all([listJobs(), listApplications(), listCandidates(), getHireSettings()]);
  const depts = [...new Map(everyJob.filter((j) => j.j.departmentId && j.dept).map((j) => [j.j.departmentId!, j.dept!])).entries()].map(([id, name]) => ({ id, name }));
  const jobs = everyJob.filter((j) => !sp.dept || String(j.j.departmentId) === sp.dept);
  const byId = new Map(jobs.map((j) => [j.j.id, j]));
  const apps = everyApp.filter((x) => byId.has(x.a.jobId));
  const inWin = (d: Date) => iso(d) >= from && iso(d) <= to;
  const added = apps.filter((x) => inWin(x.a.createdAt));
  const at = (x: (typeof apps)[number]) => x.a.hiredAt ?? x.a.stageAt;
  const hired = apps.filter((x) => x.a.stage === HIRED && inWin(at(x)));
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "NA");
  const tally = <T,>(list: T[], f: (x: T) => string) => { const c = new Map<string, number>(); for (const x of list) c.set(f(x), (c.get(f(x)) ?? 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1]); };
  const took = (x: (typeof apps)[number]) => Math.max(0, Math.round((at(x).getTime() - x.a.createdAt.getTime()) / DAY));
  const avg = (l: number[]) => (l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null);
  const live = jobs.filter((j) => ["open", "on_hold"].includes(j.j.status));

  const build: Record<string, () => View> = {
    sources: () => { const c = tally(added, (x) => x.a.source); return { tip: "Candidates added in this period, by source", bars: c, facts: [["Most sourced from", c[0]?.[0] ?? "NA"], ["Least sourced from", c.at(-1)?.[0] ?? "NA"]], head: ["Source", "Sourced", "Hired", "Hired conversion %", "Rejection %"],
      rows: c.map(([k, n]) => { const g = added.filter((x) => x.a.source === k); return [k, n, g.filter((x) => x.a.stage === HIRED).length, pct(g.filter((x) => x.a.stage === HIRED).length, n), pct(g.filter((x) => x.a.stage === ARCHIVED).length, n)]; }) }; },
    conversion: () => { const c = tally(added.filter((x) => x.a.stage === HIRED), (x) => x.a.source); return { tip: "Of the candidates added in this period, how many each source turned into hires", bars: c, facts: [["Best source", c[0]?.[0] ?? "NA"], ["Overall conversion", pct(c.reduce((a, b) => a + b[1], 0), added.length)]], head: ["Source", "Hired", "Sourced", "Conversion %"], rows: c.map(([k, n]) => { const t = added.filter((x) => x.a.source === k).length; return [k, n, t, pct(n, t)]; }) }; },
    time: () => { const g = tally(hired, (x) => x.job).map(([k]) => [k, avg(hired.filter((x) => x.job === k).map(took)) ?? 0] as [string, number]); const a = avg(hired.map(took)); return { tip: "Average days from being added to being hired, for people hired in this period", bars: g, facts: [["Average time to hire", a == null ? "NA" : `${a} days`], ["People hired", hired.length]], head: ["Candidate", "Job", "Source", "Hired on", "Days"], rows: hired.map((x) => [`${x.a.firstName} ${x.a.lastName}`, x.job, x.a.source, fD(iso(at(x))), took(x)]) }; },
    open: () => { const left = (j: (typeof jobs)[number]) => Math.max(0, j.j.openings - j.hired); const c = [...new Set(live.map((j) => j.dept ?? "Not Specified"))].map((d) => [d, live.filter((j) => (j.dept ?? "Not Specified") === d).reduce((a, j) => a + left(j), 0)] as [string, number]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]); return { tip: "Positions still to fill in active jobs today. The dates don't change this one.", bars: c, facts: [["Open positions", c.reduce((a, b) => a + b[1], 0)], ["Active jobs", live.length]], head: ["Job", "Department", "Location", "Openings", "Hired", "Open", "Target date"], rows: live.map((j) => [j.j.title, j.dept ?? "Not Specified", j.loc ?? "—", j.j.openings, j.hired, left(j), j.j.targetDate ? fD(j.j.targetDate) : "NA"]) }; },
    hired: () => { const c = tally(hired, (x) => byId.get(x.a.jobId)!.dept ?? "Not Specified"); return { tip: "People hired in this period, by department", bars: c, facts: [["Hired", hired.length], ["Departments", c.length]], head: ["Candidate", "Job", "Department", "Source", "Hired on"], rows: hired.map((x) => [`${x.a.firstName} ${x.a.lastName}`, x.job, byId.get(x.a.jobId)!.dept ?? "Not Specified", x.a.source, fD(iso(at(x)))]) }; },
    offers: () => { const o = cands.filter((x) => x.c.jobId && byId.has(x.c.jobId) && x.c.offerReleasedAt && inWin(x.c.offerReleasedAt)); const st = (x: (typeof o)[number]) => (["offer_accepted", "hired"].includes(x.c.stage) ? "Accepted" : x.c.stage === "offer_declined" ? "Declined" : x.c.stage === "archived" ? "Withdrawn" : "Pending"); const c = tally(o, st); const n = (k: string) => c.find(([x]) => x === k)?.[1] ?? 0; return { tip: "Offers released in this period. The rate leaves out offers still waiting for an answer.", bars: c, facts: [["Offer acceptance rate", pct(n("Accepted"), n("Accepted") + n("Declined"))], ["Offers released", o.length]], head: ["Candidate", "Job", "Released on", "Status"], rows: o.map((x) => [`${x.c.firstName} ${x.c.lastName}`, byId.get(x.c.jobId!)!.j.title, fD(iso(x.c.offerReleasedAt!)), st(x)]) }; },
    funnel: () => { const stages = [...new Set([...s.stages, ...added.map((x) => x.a.stage).filter((k) => ![PREBOARDING, HIRED, ARCHIVED].includes(k)), PREBOARDING, HIRED, ARCHIVED])]; const c = stages.map((k) => [k, added.filter((x) => x.a.stage === k).length] as [string, number]); return { tip: "Where candidates added in this period are now", bars: added.length ? c : [], facts: [["Candidates added", added.length], ["Hired", pct(c.find(([k]) => k === HIRED)![1], added.length)]], head: ["Stage", "Candidates", "Share"], rows: added.length ? c.map(([k, n]) => [k, n, pct(n, added.length)]) : [] }; },
    referrals: () => { const r = added.filter((x) => x.a.referredById); const c = tally(r, (x) => x.ref ?? "—"); return { tip: "Employee referrals added in this period", bars: c, facts: [["Referrals", r.length], ["Hired", r.filter((x) => x.a.stage === HIRED).length]], head: ["Candidate", "Job", "Referred by", "Stage", "Referred on"], rows: r.map((x) => [`${x.a.firstName} ${x.a.lastName}`, x.job, x.ref ?? "—", x.a.stage, fD(iso(x.a.createdAt))]) }; },
    effort: () => { const rec = (x: (typeof apps)[number]) => byId.get(x.a.jobId)!.rec ?? "No recruiter"; const names = [...new Set([...jobs.map((j) => j.rec ?? "No recruiter")])]; const rows = names.map((n) => [n, live.filter((j) => (j.rec ?? "No recruiter") === n).length, added.filter((x) => rec(x) === n).length, hired.filter((x) => rec(x) === n).length, added.filter((x) => rec(x) === n && x.a.stage === ARCHIVED).length] as [string, number, number, number, number]); return { tip: "Candidates added and hired in this period on each recruiter's jobs", bars: rows.map((r) => [r[0], r[2]] as [string, number]).filter(([, n]) => n), facts: [["Recruiters", names.filter((n) => n !== "No recruiter").length], ["Positions closed", hired.length]], head: ["Recruiter", "Active jobs", "Candidates added", "Hired", "Archived"], rows }; },
    idle: () => { const last = (id: number, start: Date) => Math.max(start.getTime(), ...apps.filter((x) => x.a.jobId === id).map((x) => Math.max(x.a.stageAt.getTime(), x.a.createdAt.getTime()))); const l = live.map((j) => ({ j, d: Math.floor((msNow() - last(j.j.id, j.j.createdAt)) / DAY) })).filter((x) => x.d >= 7).sort((a, b) => b.d - a.d); return { tip: "Active jobs where no candidate was added or moved in the last 7 days or more. The dates don't change this one.", bars: l.map((x) => [x.j.j.title, x.d] as [string, number]), facts: [["Jobs with no activity", l.length], ["Longest", l[0] ? `${l[0].d} days` : "NA"]], head: ["Job", "Recruiter", "Status", "Days without activity"], rows: l.map((x) => [x.j.j.title, x.j.rec ?? "No recruiter", JOB_STATUS[x.j.j.status][0], x.d]) }; },
    reasons: () => { const a = apps.filter((x) => x.a.stage === ARCHIVED && inWin(x.a.stageAt)); const c = tally(a, (x) => x.a.archiveReason ?? "No reason"); return { tip: "Candidates archived in this period, by reason", bars: c, facts: [["Archived", a.length], ["Most common", c[0]?.[0] ?? "NA"]], head: ["Reason", "Candidates", "Share"], rows: c.map(([k, n]) => [k, n, pct(n, a.length)]) }; },
  };
  const view = build[m]();
  const top = Math.max(1, ...(view.bars ?? []).map(([, n]) => n));
  const keep = new URLSearchParams(Object.entries({ dept: sp.dept, from: sp.from, to: sp.to }).filter(([, x]) => x) as [string, string][]).toString();
  return (
    <>
      <Head title="Discover your hiring insights" />
      <div className="kq-split">
        <SideList label="Insights" groups={MENU.map(([t, items]) => ({ title: t, items: items.map(([k, label]) => ({ href: `/hire/insights?m=${k}${keep ? `&${keep}` : ""}`, label, on: k === m })) }))} />
        <div>
          <Head title={<>{title} <span className="info" data-tip={view.tip}>i</span></>}><DashFilters depts={depts} from={from} to={to} showRange /></Head>
          <section className="card kq-gap">{view.bars?.length ? <div className="hk-funnel kq-chart">{view.bars.slice(0, 15).map(([k, n]) => <div key={k} className="hk-fr"><span>{k}</span><div className="hr-bar"><i style={{ width: `${(n / top) * 100}%`, background: "var(--pri)" }} /></div><b>{n}</b></div>)}</div> : <HireEmpty art="box" title="No Records found" />}
            <dl className="kq-facts">{view.facts?.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl></section>
          <Head title={m === "sources" ? "Sourcing statistics" : "Details"}><span className="muted">Total: {view.rows.length}</span></Head>
          <section className="card scroll-x"><table className="grid"><thead><tr>{view.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>
            {view.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}
            {!view.rows.length ? <tr><td colSpan={view.head.length} className="empty kq-none">No records found</td></tr> : null}
          </tbody></table></section>
        </div>
      </div>
    </>
  );
}
