import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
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
  const id = Number((await params).id);
  const db = await getDb();
  const by = alias(t.employees, "by"), hm = alias(t.employees, "hm"), rep = alias(t.employees, "rep"), dec = alias(t.employees, "dec");
  const [x] = await db.select({ r: t.requisitions, dept: t.departments.name, loc: t.locations.name, by: by.displayName, hm: hm.displayName, rep: rep.displayName, dec: dec.displayName })
    .from(t.requisitions).leftJoin(t.departments, eq(t.requisitions.departmentId, t.departments.id)).leftJoin(t.locations, eq(t.requisitions.locationId, t.locations.id))
    .leftJoin(by, eq(t.requisitions.requestedById, by.id)).leftJoin(hm, eq(t.requisitions.hiringManagerId, hm.id)).leftJoin(rep, eq(t.requisitions.replacingId, rep.id))
    .leftJoin(dec, eq(t.requisitions.decidedById, dec.id)).where(eq(t.requisitions.id, id));
  const admin = isHireAdmin(v);
  if (!x || !(admin || x.r.requestedById === v.id || x.r.hiringManagerId === v.id)) notFound();
  const { r } = x;
  const [[job], log] = await Promise.all([db.select().from(t.jobs).where(eq(t.jobs.requisitionId, r.id)), activityFor([`requisition:${r.id}`])]);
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
