import Link from "next/link";
import { notFound } from "next/navigation";
import { deptMap, empMap, getCoreState, getLifecycleState, locMap } from "@/lib/api-store";
import { requireViewer } from "@/lib/auth/current";
import { isHireAdmin } from "@/lib/hire";
import { EMP_TYPE, inr, REQ_STATUS } from "@/lib/hire-rules";
import { activityFor } from "@/lib/notify";
import { fD } from "@/lib/fmt";
import { RequisitionDecision } from "@/components/hire/hire-ui";

export const metadata = { title: "Hire · Requisition" };
const ist = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function Requisition({ params }: { params: Promise<{ id: string }> }) {
  const v = await requireViewer();
  const id = (await params).id.trim();
  const [lc, core, log] = await Promise.all([getLifecycleState(), getCoreState(), activityFor([`requisition:${id}`])]);
  const r = lc.requisitions.find((x) => x.id === id);
  const admin = isHireAdmin(v);
  if (!r || !(admin || r.requestedById === v.id || r.hiringManagerId === v.id)) notFound();
  const em = empMap(core.employees), dm = deptMap(core.departments), lm = locMap(core.locations);
  const x = {
    r,
    dept: r.departmentId ? dm.get(r.departmentId)?.name ?? null : null,
    loc: r.locationId ? lm.get(r.locationId)?.name ?? null : null,
    by: em.get(r.requestedById)?.displayName ?? "—",
    hm: r.hiringManagerId ? em.get(r.hiringManagerId)?.displayName ?? null : null,
    rep: r.replacingId ? em.get(r.replacingId)?.displayName ?? null : null,
    dec: r.decidedById ? em.get(r.decidedById)?.displayName ?? null : null,
  };
  const job = lc.jobs.find((j) => j.requisitionId === r.id);
  return (
    <>
      <div className="hr-jh card">
        <div><h2>{r.title} <span className={`pill ${REQ_STATUS[r.status][1]}`}>{REQ_STATUS[r.status][0]}</span></h2>
          <p className="muted">Requisition #{r.id} · raised by {x.by} on {fD(r.createdAt.toISOString().slice(0, 10))}</p></div>
        <div className="row-acts">
          {admin ? <RequisitionDecision id={r.id} pending={r.status === "pending"} canClose={r.status === "approved" || r.status === "pending"} /> : null}
          {job ? <Link className="btn pri" href={`/hire/jobs/${job.id}`}>Open job {job.code}</Link> : admin && r.status === "approved" ? <Link className="btn pri" href={`/hire/jobs/new?req=${r.id}`}>Start hiring</Link> : null}
        </div>
      </div>
      <div className="cols g2" style={{ marginTop: 12 }}>
        <section className="card"><div className="card-h"><h3>Position</h3></div><dl className="dl card-b">
          <dt>Department</dt><dd>{x.dept ?? "—"}</dd><dt>Location</dt><dd>{x.loc ?? "—"}</dd><dt>Worker type</dt><dd>{EMP_TYPE[r.employmentType] ?? r.employmentType}</dd>
          <dt>Openings</dt><dd>{r.openings}</dd><dt>Budget (annual CTC)</dt><dd>{r.budgetMin || r.budgetMax ? `${inr(r.budgetMin) || "—"} – ${inr(r.budgetMax) || "—"}` : "—"}</dd>
          <dt>Hiring due</dt><dd>{fD(r.dueDate)}</dd><dt>Type</dt><dd>{r.kind === "backfill" ? `Backfill for ${x.rep ?? "—"}` : "New position"}</dd><dt>Hiring manager</dt><dd>{x.hm ?? "—"}</dd></dl></section>
        <section className="card"><div className="card-h"><h3>Justification and decision</h3></div>
          <p style={{ whiteSpace: "pre-wrap" }}>{r.justification}</p>
          {r.decidedAt ? <p className="muted small" style={{ marginTop: 12 }}>{r.status === "rejected" ? "Rejected" : "Decided"} by {x.dec ?? "—"} on {fD(r.decidedAt.toISOString().slice(0, 10))}{r.decisionNote ? `: “${r.decisionNote}”` : ""}</p> : <p className="muted small" style={{ marginTop: 12 }}>Waiting for HR approval.</p>}
        </section>
      </div>
      <section className="card" style={{ marginTop: 16 }}><div className="card-h"><h3>Activity</h3></div>
        <div className="card-b ib-log" style={{ border: 0, margin: 0 }}>{log.length ? <ol>{log.map((l) => <li key={l.id}><b>{l.actorLabel}</b> · {l.action}<time>{ist(l.at)}</time>{l.note ? <p>{l.note}</p> : null}</li>)}</ol> : <p className="muted">No activity yet.</p>}</div></section>
    </>
  );
}
