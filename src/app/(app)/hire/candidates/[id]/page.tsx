import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { canSeeApplication, canSeeJob, duplicatesOf, getHireSettings, hireLookups, isHireAdmin } from "@/lib/hire";
import { ARCHIVED, flowOf, HIRED, inr, MODE, PREBOARDING, RECO } from "@/lib/hire-rules";
import { STAGE } from "@/lib/onboarding-rules";
import { activityFor } from "@/lib/notify";
import { fD } from "@/lib/fmt";
import { Avatar } from "@/components/ui";
import { CancelInterviewButton, CommentBox, ScheduleButton, ScorecardForm, StageActions, TagsEditor } from "@/components/hire/hire-ui";

export const metadata = { title: "Hire · Candidate" };
const ist = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function HireCandidate({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ iv?: string; archive?: string }> }) {
  const v = await requireViewer();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const db = await getDb();
  const [x] = await db.select({ a: t.applications, j: t.jobs, ref: t.employees.displayName }).from(t.applications).innerJoin(t.jobs, eq(t.applications.jobId, t.jobs.id))
    .leftJoin(t.employees, eq(t.applications.referredById, t.employees.id)).where(eq(t.applications.id, Number(id)));
  if (!x || !(await canSeeApplication(v, x.a, x.j))) notFound();
  const { a, j } = x;
  const team = canSeeJob(v, j);
  const admin = isHireAdmin(v);
  const [s, lk, ivs, cards, log, dups, cand] = await Promise.all([
    getHireSettings(), hireLookups(),
    db.select().from(t.interviews).where(eq(t.interviews.applicationId, a.id)).orderBy(asc(t.interviews.startsAt)),
    db.select({ sc: t.scorecards, who: t.employees.displayName }).from(t.scorecards).innerJoin(t.employees, eq(t.scorecards.interviewerId, t.employees.id)).where(eq(t.scorecards.applicationId, a.id)),
    activityFor([`application:${a.id}`]),
    team ? duplicatesOf(a) : Promise.resolve([]),
    a.candidateId ? db.select().from(t.candidates).where(eq(t.candidates.id, a.candidateId)).then((r) => r[0] ?? null) : Promise.resolve(null),
  ]);
  const ivPeople = ivs.length ? await db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(inArray(t.employees.id, [...new Set(ivs.flatMap((i) => i.interviewerIds))])) : [];
  const pname = new Map(ivPeople.map((p) => [p.id, p.name]));
  const name = `${a.firstName} ${a.lastName}`.trim();
  const flow = flowOf(j.stages);
  const crit = j.scorecard.length ? j.scorecard : s.scorecard;
  // Interviewers outside the hiring team see only their own scorecard.
  const visibleCards = team ? cards : cards.filter((c) => c.sc.interviewerId === v.id);
  const avg = (r: Record<string, number>) => { const n = Object.values(r); return n.length ? (n.reduce((p, q) => p + q, 0) / n.length).toFixed(1) : "—"; };
  return (
    <>
      <div className="hr-jh card">
        <div className="person"><Avatar name={name} size="lg" /><span>
          <h2>{name} <span className={`pill ${a.stage === ARCHIVED ? "bad" : a.stage === HIRED ? "ok" : a.stage === PREBOARDING ? "pri" : ""}`}>{a.stage}</span>{a.talentPool ? <span className="pill pri">Talent Pool</span> : null}</h2>
          <p className="muted">{team ? <Link href={`/hire/jobs/${j.id}`}>{j.title}</Link> : j.title} · {j.code} · {a.source}{x.ref ? ` (referred by ${x.ref})` : ""} · added {fD(a.createdAt.toISOString().slice(0, 10))}</p>
          {a.archiveReason && a.stage === ARCHIVED ? <p className="small neg">Archived: {a.archiveReason}</p> : null}</span></div>
        {team ? <StageActions id={a.id} stage={a.stage} flow={flow} reasons={s.archiveReasons} isAdmin={admin} pool={!!a.talentPool} archived={a.stage === ARCHIVED} /> : null}
      </div>
      {team ? <div className="hr-steps">{flow.map((st, i) => <span key={st} className={st === a.stage ? "on" : flow.indexOf(a.stage) > i ? "done" : ""}>{st}</span>)}</div> : null}
      {cand ? (
        <div className="ex-banner" style={{ margin: "12px 0" }}><span>In preboarding: <b>{STAGE[cand.stage][0]}</b>{cand.offer ? ` · offer ${inr(cand.offer.ctc)}, joining ${fD(cand.offer.joiningDate)}` : " · no offer yet"}. Offers, documents and “Add as employee” are in Org → Onboarding.</span>
          {admin ? <Link className="btn pri sm" href={cand.employeeId ? `/people/${cand.employeeId}` : `/org/onboarding/candidates/${cand.id}`}>{cand.employeeId ? "Open employee" : "Open preboarding"}</Link> : null}</div>
      ) : null}
      <div className="cols g2" style={{ marginTop: 12 }}>
        <section className="card"><div className="card-h"><h3>Profile</h3></div>
          <dl className="dl card-b">
            <dt>Email</dt><dd>{a.email}</dd><dt>Mobile</dt><dd>{a.phone ?? "—"}</dd>
            <dt>Current role</dt><dd>{[a.currentTitle, a.currentCompany].filter(Boolean).join(" at ") || "—"}</dd>
            <dt>Experience</dt><dd>{a.experienceYears ? `${a.experienceYears} years` : "—"}</dd>
            {team ? <><dt>Current CTC</dt><dd>{inr(a.currentCtc) || "—"}</dd><dt>Expected CTC</dt><dd>{inr(a.expectedCtc) || "—"}</dd></> : null}
            <dt>Notice period</dt><dd>{a.noticeDays != null ? `${a.noticeDays} days` : "—"}</dd>
            <dt>LinkedIn</dt><dd>{a.linkedin ? <a href={a.linkedin.startsWith("http") ? a.linkedin : `https://${a.linkedin}`} target="_blank" rel="noopener noreferrer">Profile ↗</a> : "—"}</dd>
            <dt>Resume</dt><dd>{a.resumeFileId ? <a href={`/api/files/${a.resumeFileId}`} target="_blank" rel="noopener noreferrer">Open resume ↗</a> : "—"}</dd>
            <dt>Consent</dt><dd>{a.consentAt ? `Given ${fD(a.consentAt.toISOString().slice(0, 10))}` : "Not recorded"}</dd>
          </dl>
          {team ? <><h4 style={{ marginTop: 12 }}>Tags</h4><div className="hr-tagrow">{a.tags.map((tg) => <span key={tg} className="pill">{tg}</span>)}</div><TagsEditor id={a.id} tags={a.tags} /></> : null}
          {dups.length ? <><h4 style={{ marginTop: 12 }}>Also applied to</h4><ul className="hr-dups">{dups.map((d) => <li key={d.a.id}><Link href={`/hire/candidates/${d.a.id}`}>{d.job}</Link> · {d.a.stage}</li>)}</ul></> : null}
        </section>
        <section className="card"><div className="card-h"><h3>Interviews</h3>{team && j.stages.includes(a.stage) ? <ScheduleButton applicationId={a.id} people={lk.people} stage={a.stage} /> : null}</div>
          {ivs.length ? <ul className="hr-ivs">{ivs.map((iv) => {
            const mine = iv.interviewerIds.includes(v.id);
            const my = cards.find((c) => c.sc.interviewId === iv.id && c.sc.interviewerId === v.id);
            const got = cards.filter((c) => c.sc.interviewId === iv.id).length;
            return (
              <li key={iv.id} className={iv.status}>
                <div><b>{iv.stage}</b> · {ist(iv.startsAt)} · {iv.minutes} min · {MODE[iv.mode]}{iv.where ? <> · {iv.where.startsWith("http") ? <a href={iv.where} target="_blank" rel="noopener noreferrer">Join link</a> : iv.where}</> : null}</div>
                <div className="muted small">With {iv.interviewerIds.map((i) => pname.get(i) ?? "—").join(", ")} · {iv.status === "scheduled" ? `${got}/${iv.interviewerIds.length} scorecards` : iv.status}</div>
                <div className="row-acts">
                  {mine && iv.status !== "cancelled" ? <ScorecardForm interviewId={iv.id} criteria={crit} existing={my ? { ratings: my.sc.ratings, recommendation: my.sc.recommendation, notes: my.sc.notes } : null} autoOpen={sp.iv === String(iv.id) && !my} /> : null}
                  {iv.status === "scheduled" ? <a className="btn out sm" href={`/api/hire/ics/${iv.id}`}>Add to calendar</a> : null}
                  {team && iv.status === "scheduled" ? <CancelInterviewButton id={iv.id} /> : null}
                </div>
              </li>
            );
          })}</ul> : <p className="muted">No interviews yet.{team ? " Schedule one while the candidate is in the hiring flow." : ""}</p>}
        </section>
      </div>
      <section className="card" style={{ marginTop: 16 }}><div className="card-h"><h3>Scorecards</h3><span className="count">{visibleCards.length}</span></div>
        {visibleCards.length ? <div className="hr-cards">{visibleCards.map(({ sc, who }) => (
          <div key={sc.id} className="hr-sc"><div className="hr-sc-h"><b>{who}</b><span className={`pill ${RECO[sc.recommendation][1]}`}>{RECO[sc.recommendation][0]}</span><span className="muted small">avg {avg(sc.ratings)} / 5 · {ivs.find((i) => i.id === sc.interviewId)?.stage}</span></div>
            <dl className="dl card-b">{Object.entries(sc.ratings).map(([k, n]) => <><dt key={`${k}-t`}>{k}</dt><dd key={`${k}-d`}>{"★".repeat(n)}<span className="muted">{"★".repeat(5 - n)}</span></dd></>)}</dl>
            {sc.notes ? <p className="small">{sc.notes}</p> : null}</div>
        ))}</div> : <p className="muted">No scorecards yet.</p>}
      </section>
      <section className="card" style={{ marginTop: 16 }}><div className="card-h"><h3>Activity and notes</h3></div>
        <CommentBox id={a.id} />
        <div className="card-b ib-log" style={{ border: 0, margin: 0 }}>{log.length ? <ol>{[...log].reverse().map((l) => <li key={l.id}><b>{l.actorLabel}</b> · {l.action}<time>{ist(l.at)}</time>{l.note ? <p>{l.note}</p> : null}</li>)}</ol> : <p className="muted">No activity yet.</p>}</div>
      </section>
      {sp.archive && team ? <p className="muted small">Use Archive above to pick a reason.</p> : null}
    </>
  );
}
