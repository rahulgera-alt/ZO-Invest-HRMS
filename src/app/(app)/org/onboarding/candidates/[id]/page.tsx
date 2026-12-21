import Link from "next/link";
import { inr } from "@/lib/hire-rules";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { t } from "@/db";
import { getDb } from "@/db";
import { getOnboardingSettings, listCandidates } from "@/lib/onboarding";
import { activityFor } from "@/lib/notify";
import { STAGE } from "@/lib/onboarding-rules";
import { fD } from "@/lib/fmt";
import { Avatar, EMPLOYMENT_TYPES } from "@/components/ui";
import { CandidateActions, CandidateButton, DocVerify, OfferButton } from "@/components/onboarding/onb-ui";
import { BgvButton } from "@/components/hire/hire-ui";
import { BGV_LABEL } from "@/lib/hire-rules";
import { onbLookups } from "../../lk";

export const metadata = { title: "Candidate" };
const ist = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const STEPS = [["preboarding", "Preboarding"], ["offer_released", "Offer released"], ["offer_accepted", "Offer accepted"], ["hired", "Hired"]] as const;

export default async function CandidatePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const all = await listCandidates();
  const row = all.find((r) => r.c.id === id);
  if (!row) notFound();
  const { c, dept, loc, manager } = row;
  const [lk, s, log] = await Promise.all([onbLookups(), getOnboardingSettings(), activityFor([`candidate:${c.id}`])]);
  const db = await getDb();
  const [emp] = c.employeeId ? await db.select({ code: t.employees.code }).from(t.employees).where(eq(t.employees.id, c.employeeId)) : [];
  const [job] = c.jobId ? await db.select({ code: t.jobs.code, title: t.jobs.title }).from(t.jobs).where(eq(t.jobs.id, c.jobId)) : [];
  const name = `${c.firstName} ${c.lastName}`.trim();
  const [l, cls] = STAGE[c.stage];
  const at = STEPS.findIndex(([k]) => k === c.stage);
  const open = !["hired", "archived"].includes(c.stage);
  return (
    <>
      <div className="ta-head">
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <Link href="/org/onboarding" className="iconbtn" aria-label="Back to preboarding">←</Link>
          <Avatar name={name} />
          <div><h2>{name} <span className={`pill ${cls}`} style={{ verticalAlign: 2 }}>{l}</span></h2><div className="muted small">{[c.designation, dept, loc].filter(Boolean).join(" · ")}</div></div>
        </div>
        <div className="ta-head-r">
          {open ? <CandidateButton lk={lk} label="Edit details" value={{ id: c.id, firstName: c.firstName, lastName: c.lastName, email: c.email, phone: c.phone ?? "", gender: c.gender ?? "", designation: c.designation ?? "", departmentId: c.departmentId, locationId: c.locationId, managerId: c.managerId, employmentType: c.employmentType, joiningDate: c.joiningDate ?? "" }} /> : null}
          {open && c.stage !== "offer_accepted" ? <OfferButton ctx={{ candidateId: c.id, template: s.offerTemplate, offer: c.offer, joiningDate: c.joiningDate, values: { first_name: c.firstName, full_name: name, job_title: c.designation ?? "", department: dept ?? "", location: loc ?? "", manager: manager ?? "" } }} /> : null}
        </div>
      </div>
      {at >= 0 ? <div className="ex-stage">{STEPS.map(([k, lbl], i) => <span key={k} className={i < at ? "done" : i === at ? "cur" : ""}>{lbl}</span>)}</div> : null}
      <div style={{ marginBottom: 16 }}><CandidateActions id={c.id} stage={c.stage} token={c.token} /></div>
      {c.stage === "hired" && c.employeeId ? <div className="ex-banner" style={{ background: "var(--ok-soft)" }}><span className="grow"><b>Hired as {emp?.code}.</b> Onboarding tasks are running.</span><Link className="btn out sm" href={`/org/onboarding/joiners/${c.employeeId}`}>View onboarding</Link><Link className="btn out sm" href={`/people/${c.employeeId}`}>Profile</Link></div> : null}
      {job && c.applicationId ? <div className="ex-banner" style={{ marginBottom: 16 }}><span className="grow">From <b>Hire</b> · {job.code} · {job.title}. Interviews, scorecards and the hiring history are in the Hire profile.</span><Link className="btn out sm" href={`/hire/candidates/${c.applicationId}`}>Hire profile</Link></div> : null}
      <div className="cols g2">
        <section className="card">
          <div className="card-h"><h3>Candidate details</h3></div>
          <dl className="dl card-b">
            <dt>Email</dt><dd>{c.email}</dd><dt>Mobile</dt><dd>{c.phone ?? "—"}</dd><dt>Gender</dt><dd>{c.gender ?? "—"}</dd>
            <dt>Job title</dt><dd>{c.designation ?? "—"}</dd><dt>Department</dt><dd>{dept ?? "—"}</dd><dt>Location</dt><dd>{loc ?? "—"}</dd>
            <dt>Reporting manager</dt><dd>{manager ?? "—"}</dd><dt>Worker type</dt><dd>{EMPLOYMENT_TYPES[c.employmentType]}</dd>
            <dt>Joining date</dt><dd>{c.offer?.joiningDate ?? c.joiningDate ? fD((c.offer?.joiningDate ?? c.joiningDate)!) : "—"}</dd>
            {c.archiveReason ? <><dt>Archived</dt><dd>{c.archiveReason}</dd></> : null}
          </dl>
        </section>
        <section className="card">
          <div className="card-h"><h3>Documents</h3><span className="count">{c.docs.filter((d) => d.status === "verified").length}/{c.docs.length}</span></div>
          {c.docs.map((d, i) => (
            <div key={i} className="ap">
              <div className={`avatar ${d.status === "verified" ? "ok" : ""}`}>{d.status === "verified" ? "✓" : d.status === "rejected" ? "!" : "•"}</div>
              <div><div className="who">{d.name} {d.required ? <span className="req" style={{ color: "var(--bad)" }}>*</span> : null}</div>
                <div className="det"><span className={`pill ${({ pending: "neutral", uploaded: "Pending", verified: "Approved", rejected: "Rejected" })[d.status]}`}>{({ pending: "Not uploaded", uploaded: "To verify", verified: "Verified", rejected: "Rejected" })[d.status]}</span>
                  {d.fileId ? <a href={`/api/files/${d.fileId}`} target="_blank" rel="noopener noreferrer">{d.fileName ?? "Open file"}</a> : null}
                  {d.uploadedAt ? <span>{ist(new Date(d.uploadedAt))}</span> : null}</div>
                {d.note ? <div className="muted small" style={{ marginTop: 4 }}>{d.note}</div> : null}</div>
              {open ? <DocVerify id={c.id} index={i} name={d.name} status={d.status} /> : <span />}
            </div>
          ))}
          {!c.docs.length ? <div className="empty small">No documents requested.</div> : null}
        </section>
        <section className="card">
          <div className="card-h"><h3>Background verification</h3><span className={`pill ${BGV_LABEL[c.bgv?.status ?? "not_started"][1]}`}>{BGV_LABEL[c.bgv?.status ?? "not_started"][0]}</span>{c.stage !== "archived" ? <span style={{ marginLeft: "auto" }}><BgvButton candidateId={c.id} value={c.bgv} /></span> : null}</div>
          <dl className="dl card-b"><dt>Agency</dt><dd>{c.bgv?.agency ?? "—"}</dd><dt>Note</dt><dd>{c.bgv?.note ?? "—"}</dd><dt>Updated</dt><dd>{c.bgv?.updatedAt ? `${ist(new Date(c.bgv.updatedAt))} by ${c.bgv.by ?? "—"}` : "—"}</dd></dl>
        </section>
        {c.offer ? (
          <section className="card">
            <div className="card-h"><h3>Offer</h3><span className="muted small">{c.offerReleasedAt ? `Released ${ist(c.offerReleasedAt)}` : ""}</span></div>
            <div className="card-b"><dl className="dl" style={{ marginBottom: 12 }}><dt>CTC</dt><dd>{inr(c.offer.ctc)}</dd><dt>Joining</dt><dd>{fD(c.offer.joiningDate)}</dd>{c.respondedAt ? <><dt>Response</dt><dd>{c.stage === "offer_declined" ? "Declined" : "Accepted"} · {ist(c.respondedAt)}{c.responseNote ? <div className="muted">“{c.responseNote}”</div> : null}</dd></> : null}</dl>
              <div className="onb-letter">{c.offer.letter}</div></div>
          </section>
        ) : null}
        <section className="card">
          <div className="card-h"><h3>Activity</h3></div>
          <div className="card-b ib-log" style={{ border: 0, margin: 0 }}>
            {log.length ? <ol>{log.map((x) => <li key={x.id}><b>{x.actorLabel}</b> · {x.action}<time>{ist(x.at)}</time>{x.note ? <p>{x.note}</p> : null}</li>)}</ol> : <p className="muted">No activity yet.</p>}
          </div>
        </section>
      </div>
    </>
  );
}
