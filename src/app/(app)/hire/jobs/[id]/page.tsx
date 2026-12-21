import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { canSeeJob, daysSince, getHireSettings, isHireAdmin, listApplications, listJobs } from "@/lib/hire";
import { ARCHIVED, EMP_TYPE, flowOf, HIRED, JOB_STATUS, VISIBILITY } from "@/lib/hire-rules";
import { activityFor } from "@/lib/notify";
import { fD } from "@/lib/fmt";
import { AddCandidateButton, Board, CandidateList, JobStateMenu } from "@/components/hire/hire-ui";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const db = await getDb();
  const [j] = await db.select({ title: t.jobs.title }).from(t.jobs).where(eq(t.jobs.id, Number((await params).id)));
  return { title: j ? `Hire · ${j.title}` : "Hire · Job" };
}

const TABS = [["candidates", "Candidates"], ["checklist", "Checklist"], ["info", "Job info"], ["setup", "Hiring setup"], ["analytics", "Analytics"], ["activity", "Activity"]] as const;

export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; view?: string }> }) {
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
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "candidates";
  const list = sp.view === "list";
  const link = `/careers/${j.id}`;
  const checklist = [
    ["Job description written", j.description.trim().length > 40],
    ["Hiring manager set", !!j.hiringManagerId], ["Recruiter set", !!j.recruiterId],
    ["Scorecard criteria added", j.scorecard.length > 0], ["Hiring flow has stages", j.stages.length > 0],
    ["Published (Online) or kept offline on purpose", j.visibility !== "offline" || apps.length > 0], ["First candidate added", apps.length > 0],
  ] as const;
  const log = tab === "activity" ? await activityFor([`job:${j.id}`]) : [];
  return (
    <>
      <div className="hr-jh card">
        <div><h2>{j.priority ? "★ " : ""}{j.title} <span className="muted">{j.code}</span></h2>
          <p className="muted">{[row.dept, row.loc, EMP_TYPE[j.employmentType]].filter(Boolean).join(" · ")} · {row.hired}/{j.openings} hired{j.targetDate ? ` · target ${fD(j.targetDate)}` : ""}{j.requisitionId ? <> · <Link href={`/hire/requisitions/${j.requisitionId}`}>Requisition #{j.requisitionId}</Link></> : null}</p>
          <p className="small"><span className={`pill ${JOB_STATUS[j.status][1]}`}>{JOB_STATUS[j.status][0]}</span> <span className={`pill ${VISIBILITY[j.visibility][1]}`}>{VISIBILITY[j.visibility][0]}</span>{j.internal && j.visibility !== "confidential" ? <span className="pill pri">Internal job</span> : null}</p></div>
        <div className="row-acts">
          {j.visibility === "online" ? <a className="btn out sm" href={link} target="_blank" rel="noreferrer">Career page ↗</a> : null}
          {admin ? <><JobStateMenu id={j.id} status={j.status} visibility={j.visibility} priority={!!j.priority} /><Link className="btn out sm" href={`/hire/jobs/${j.id}/edit`}>Edit job</Link></> : null}
          {j.status === "open" ? <AddCandidateButton jobId={j.id} sources={s.sources} /> : null}
        </div>
      </div>
      <div className="ta-sub">{TABS.map(([k, l]) => <Link key={k} href={`/hire/jobs/${j.id}?tab=${k}`} className={k === tab ? "on" : ""}>{l}{k === "candidates" ? ` (${row.active})` : ""}</Link>)}</div>
      {tab === "candidates" ? (
        <>
          <div className="hr-stages">{[...flow, ARCHIVED].map((st) => <span key={st}><b>{row.byStage[st] ?? 0}</b>{st}</span>)}
            <div className="seg" style={{ marginLeft: "auto" }}><Link href={`/hire/jobs/${j.id}`} className={`btn sm ${!list ? "pri" : "out"}`} style={{ borderRadius: 0 }}>Board</Link><Link href={`/hire/jobs/${j.id}?view=list`} className={`btn sm ${list ? "pri" : "out"}`} style={{ borderRadius: 0 }}>List</Link></div></div>
          {list
            ? <CandidateList flow={flow} reasons={s.archiveReasons} rows={apps.map(({ a }) => ({ id: a.id, name: `${a.firstName} ${a.lastName}`, email: a.email, job: j.title, stage: a.stage, source: a.source, since: fD(a.stageAt.toISOString().slice(0, 10)), pool: !!a.talentPool, reason: a.archiveReason }))} />
            : <Board isAdmin={admin} cols={[...flow, ARCHIVED]} cards={apps.map(({ a }) => ({ id: a.id, name: `${a.firstName} ${a.lastName}`, sub: [a.currentTitle, a.currentCompany].filter(Boolean).join(" · ") || a.email, stage: a.stage, days: daysSince(a.stageAt), source: a.source, pool: !!a.talentPool }))} />}
          <p className="muted small">Drag a card to move it. Moving to Preboarding (HR) creates the preboarding record in Org → Onboarding; “Add as employee” there moves the candidate to {HIRED}.</p>
        </>
      ) : null}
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
