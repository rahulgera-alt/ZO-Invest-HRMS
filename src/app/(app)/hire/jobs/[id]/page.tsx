import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, gt, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { canSeeJob, daysSince, getHireSettings, isHireAdmin, listApplications, listJobs, msNow } from "@/lib/hire";
import { ARCHIVED, EMP_TYPE, flowOf, HIRED, JOB_STATUS } from "@/lib/hire-rules";
import { activityFor } from "@/lib/notify";
import { fD } from "@/lib/fmt";
import { Board, CandidateList } from "@/components/hire/hire-ui";
import { AddSplit, CandidateScope, CareerLinks, JobMore, PublishOptions, VisibilityPill } from "@/components/hire/job-ui";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const [v, db, id] = [await requireViewer(), await getDb(), Number((await params).id)];
  const [j] = Number.isInteger(id) ? await db.select().from(t.jobs).where(eq(t.jobs.id, id)) : [];
  // The title of a confidential job must not leak to people who can't open it.
  return { title: j && canSeeJob(v, j) ? `Hire · ${j.title}` : "Hire · Job" };
}

/** Keka's job tabs, in its order. Activity opens from the ••• menu. */
const TABS = [["checklist", "Checklist"], ["dashboard", "Dashboard"], ["candidates", "Candidates"], ["info", "Job Info"], ["setup", "Hiring Setup"], ["publish", "Publish Options"], ["analytics", "Analytics"]] as const;

export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; view?: string; stage?: string; mine?: string }> }) {
  const v = await requireViewer();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [row] = await listJobs(eq(t.jobs.id, Number(id)));
  if (!row || !canSeeJob(v, row.j)) notFound();
  const j = row.j;
  const admin = isHireAdmin(v);
  const [apps, s, db] = await Promise.all([listApplications(eq(t.applications.jobId, j.id)), getHireSettings(), getDb()]);
  const team = j.team.length ? await db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees) : [];
  const names = new Map(team.map((p) => [p.id, p.name]));
  const flow = flowOf(j.stages);
  const tab = sp.tab === "activity" ? "activity" : TABS.find(([k]) => k === sp.tab)?.[0] ?? "candidates";
  const board = sp.view === "board";
  const mine = sp.mine === "1";
  const stage = [...flow, ARCHIVED].find((x) => x === sp.stage) ?? flow[0];
  const shown = mine ? apps.filter(({ a }) => a.ownerId === v.id) : apps;
  const count = (st: string) => shown.filter(({ a }) => a.stage === st).length;
  const href = (p: { stage?: string; view?: string; mine?: string }) => {
    const q = new URLSearchParams(Object.entries({ stage: sp.stage, view: sp.view, mine: sp.mine, ...p }).filter(([, x]) => x) as [string, string][]).toString();
    return `/hire/jobs/${j.id}${q ? `?${q}` : ""}`;
  };
  // Talent pool people this viewer may see who aren't already on this job.
  const onJob = new Set(apps.map(({ a }) => a.email.toLowerCase()));
  const poolApps = j.status === "open" ? await listApplications(and(eq(t.applications.talentPool, 1), ne(t.applications.jobId, j.id))) : [];
  const visible = admin ? null : new Set((await listJobs()).filter((x) => canSeeJob(v, x.j)).map((x) => x.j.id));
  const pool = [...new Map(poolApps.filter((x) => !onJob.has(x.a.email.toLowerCase()) && (!visible || visible.has(x.jobId))).map((x) => [x.a.email.toLowerCase(), { id: x.a.id, name: `${x.a.firstName} ${x.a.lastName}`.trim(), sub: x.a.currentTitle || x.a.email, job: x.job }])).values()];
  const upcoming = tab === "dashboard" ? (await db.select({ id: t.interviews.id }).from(t.interviews).innerJoin(t.applications, eq(t.interviews.applicationId, t.applications.id)).where(and(eq(t.applications.jobId, j.id), eq(t.interviews.status, "scheduled"), gt(t.interviews.startsAt, new Date(msNow()))))).length : 0;
  const checklist = [
    ["Job description written", j.description.trim().length > 40],
    ["Hiring manager set", !!j.hiringManagerId], ["Recruiter set", !!j.recruiterId],
    ["Scorecard criteria added", j.scorecard.length > 0], ["Hiring flow has stages", j.stages.length > 0],
    ["Published (Online) or kept offline on purpose", j.visibility !== "offline" || apps.length > 0], ["First candidate added", apps.length > 0],
  ] as const;
  const log = tab === "activity" ? await activityFor([`job:${j.id}`]) : [];
  return (
    <>
      <header className="kj-head">
        <div className="kj-top">
          <div className="kj-ttl">
            <h2>{j.priority ? <span className="kj-star" data-tip="Priority job">★</span> : null}{j.title} <VisibilityPill id={j.id} value={j.visibility} canEdit={admin} />{j.status !== "open" ? <span className={`pill ${JOB_STATUS[j.status][1]}`}>{JOB_STATUS[j.status][0]}</span> : null}</h2>
            <p>{row.dept ?? "Not Specified"} &gt; {j.code} - {EMP_TYPE[j.employmentType]}{row.loc ? ` - ( ${row.loc} )` : ""}</p>
          </div>
          <div className="kj-acts">
            <CareerLinks id={j.id} online={j.visibility === "online" && j.status === "open"} />
            {j.status === "open" ? <AddSplit jobId={j.id} sources={s.sources} pool={pool} /> : null}
            {admin ? <JobMore id={j.id} status={j.status} priority={!!j.priority} /> : null}
          </div>
        </div>
        <nav className="kj-tabs" aria-label="Job sections">{TABS.map(([k, l]) => <Link key={k} href={`/hire/jobs/${j.id}?tab=${k}`} className={k === tab ? "on" : ""} aria-current={k === tab ? "page" : undefined}>{l}</Link>)}</nav>
      </header>
      {tab === "candidates" ? (
        <>
          <div className="kj-bar">
            <CandidateScope all={href({ mine: undefined })} mine={href({ mine: "1" })} isMine={mine} />
            <div className="kj-view">
              <Link href={href({ view: undefined })} className={board ? "" : "on"} aria-label="List view" data-tip="List view"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 6h12M9 12h12M9 18h12M3.5 6h1.5M3.5 12h1.5M3.5 18h1.5" /></svg></Link>
              <Link href={href({ view: "board" })} className={board ? "on" : ""} aria-label="Board view" data-tip="Board view"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="3" y="4" width="4.5" height="16" rx="1" /><rect x="9.7" y="4" width="4.5" height="11" rx="1" /><rect x="16.5" y="4" width="4.5" height="7" rx="1" /></svg></Link>
            </div>
          </div>
          {board ? (
            <Board isAdmin={admin} cols={[...flow, ARCHIVED]} cards={shown.map(({ a }) => ({ id: a.id, name: `${a.firstName} ${a.lastName}`, sub: [a.currentTitle, a.currentCompany].filter(Boolean).join(" · ") || a.email, stage: a.stage, days: daysSince(a.stageAt), source: a.source, pool: !!a.talentPool }))} />
          ) : (
            <>
              <div className="kj-strip">
                <div className="kj-stages">{flow.filter((x) => x !== HIRED).map((st) => <Link key={st} href={href({ stage: st })} className={st === stage ? "on" : ""} title={st} aria-current={st === stage ? "true" : undefined}><span>{st}</span><b>{count(st)}</b></Link>)}</div>
                <div className="kj-ends">
                  <Link href={href({ stage: HIRED })} className={stage === HIRED ? "on" : ""}><span><i className="ok">✓</i>{HIRED}</span><b>{count(HIRED)}</b></Link>
                  <Link href={href({ stage: ARCHIVED })} className={stage === ARCHIVED ? "on" : ""}><span><i className="bad">×</i>{ARCHIVED}</span><b>{count(ARCHIVED)}</b></Link>
                </div>
              </div>
              <h3 className="kj-st">{stage}</h3>
              {count(stage) ? (
                <CandidateList key={`${stage}-${mine}`} flow={flow} reasons={s.archiveReasons} rows={shown.filter(({ a }) => a.stage === stage).map(({ a }) => ({ id: a.id, name: `${a.firstName} ${a.lastName}`, email: a.email, job: j.title, stage: a.stage, source: a.source, since: fD(a.stageAt.toISOString().slice(0, 10)), pool: !!a.talentPool, reason: a.archiveReason }))} />
              ) : (
                <section className="card kj-empty">
                  <svg viewBox="0 0 96 104" width="86" height="94" fill="none" stroke="#c3c7d1" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden><ellipse cx="48" cy="97" rx="40" ry="5" fill="#eceef2" stroke="none" /><path d="M14 20 48 5l34 15M20 20h56M24 20v20h48V20M32 25h32v9H32zM28 40h40v7H28zM32 47l-8 48M64 47l8 48M30 60l38 30M66 60 28 90M10 95h76" /></svg>
                  <b>No candidates here</b><p>There are no candidates available to show</p>
                  {j.status === "open" && stage === flow[0] ? <div className="kj-eb"><AddSplit empty jobId={j.id} sources={s.sources} pool={pool} /></div> : null}
                </section>
              )}
            </>
          )}
        </>
      ) : null}
      {tab === "dashboard" ? (
        <div className="hk-tiles">{([["Openings", j.openings], ["Hired", row.hired], ["Active candidates", row.active], ["New this week", row.fresh], ["Upcoming interviews", upcoming], ["Target hiring date", j.targetDate ? fD(j.targetDate) : "N/A"]] as const).map(([l, n]) => <div key={l} className="card hk"><div className="hk-h"><span>{l}</span></div><div className="hk-v"><b className={n === "N/A" ? "na" : ""}>{n}</b></div></div>)}</div>
      ) : null}
      {tab === "publish" ? <PublishOptions id={j.id} visibility={j.visibility} internal={!!j.internal} canEdit={admin} /> : null}
      {tab === "checklist" ? <section className="card"><ul className="hr-check">{checklist.map(([l, ok]) => <li key={l} className={ok ? "ok" : ""}><span>{ok ? "✓" : "○"}</span>{l}</li>)}</ul></section> : null}
      {tab === "info" ? (
        <section className="card"><dl className="dl card-b">
          <dt>Experience</dt><dd>{j.experience ?? "—"}</dd><dt>Salary range</dt><dd>{j.salaryRange ?? "—"}</dd><dt>Openings</dt><dd>{j.openings}</dd><dt>Target date</dt><dd>{j.targetDate ? fD(j.targetDate) : "—"}</dd></dl>
          <div className="hr-desc">{j.description || <span className="muted">No description yet.</span>}</div></section>
      ) : null}
      {tab === "setup" ? (
        <div className="cols g2">
          <section className="card"><div className="card-h"><h3>Hiring team</h3></div><dl className="dl card-b"><dt>Hiring manager</dt><dd>{row.hm ?? "—"}</dd><dt>Recruiter</dt><dd>{row.rec ?? "—"}</dd><dt>Team</dt><dd>{j.team.map((x) => names.get(x)).filter(Boolean).join(", ") || "—"}</dd></dl></section>
          <section className="card"><div className="card-h"><h3>Hiring flow and scorecard</h3></div><ol className="hr-flow">{flow.map((x) => <li key={x}>{x}</li>)}</ol><p className="muted small">Scorecard: {j.scorecard.join(", ") || "default criteria"}</p></section>
        </div>
      ) : null}
      {tab === "analytics" ? (
        <div className="cols g2">
          <section className="card"><div className="card-h"><h3>Funnel</h3></div>
            {flow.map((st, i) => { const reached = apps.filter(({ a }) => { const k = flow.indexOf(a.stage); return k >= i; }).length; const w = apps.length ? (reached / apps.length) * 100 : 0; return <div key={st} className="hr-fun"><span>{st}</span><div><i style={{ width: `${w}%` }} /></div><b>{reached}</b></div>; })}
            <p className="muted small">Reached each stage or beyond (archived candidates count up to where they stopped only if still in the flow).</p></section>
          <section className="card"><div className="card-h"><h3>Sources and archive reasons</h3></div>
            <table className="grid"><tbody>{[...new Set(apps.map(({ a }) => a.source))].map((src) => <tr key={src}><td>{src}</td><td>{apps.filter(({ a }) => a.source === src).length}</td></tr>)}</tbody></table>
            <h4 style={{ marginTop: 12 }}>Why candidates were archived</h4>
            <table className="grid"><tbody>{[...new Set(apps.filter(({ a }) => a.stage === ARCHIVED).map(({ a }) => a.archiveReason ?? "—"))].map((r) => <tr key={r}><td>{r}</td><td>{apps.filter(({ a }) => a.stage === ARCHIVED && (a.archiveReason ?? "—") === r).length}</td></tr>)}
              {!apps.some(({ a }) => a.stage === ARCHIVED) ? <tr><td className="empty">No one archived.</td></tr> : null}</tbody></table></section>
        </div>
      ) : null}
      {tab === "activity" ? <section className="card"><div className="card-b ib-log" style={{ border: 0, margin: 0 }}>{log.length ? <ol>{log.map((l) => <li key={l.id}><b>{l.actorLabel}</b> · {l.action}<time>{fD(l.at.toISOString().slice(0, 10))}</time>{l.note ? <p>{l.note}</p> : null}</li>)}</ol> : <p className="muted">No activity yet.</p>}</div></section> : null}
    </>
  );
}
