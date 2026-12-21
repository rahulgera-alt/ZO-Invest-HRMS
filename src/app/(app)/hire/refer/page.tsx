import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { listJobs } from "@/lib/hire";
import { EMP_TYPE } from "@/lib/hire-rules";
import { fD } from "@/lib/fmt";
import { ReferForm } from "@/components/hire/hire-ui";

export const metadata = { title: "Hire · Internal jobs" };

/** Keka "Internal job postings": every employee sees open internal jobs and can refer someone. */
export default async function Refer({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const db = await getDb();
  const [jobs, mine] = await Promise.all([
    listJobs(and(eq(t.jobs.status, "open"), eq(t.jobs.internal, 1))),
    db.select({ a: t.applications, job: t.jobs.title }).from(t.applications).innerJoin(t.jobs, eq(t.applications.jobId, t.jobs.id)).where(eq(t.applications.referredById, v.id)).orderBy(desc(t.applications.createdAt)),
  ]);
  const open = jobs.filter((j) => j.j.visibility !== "confidential");
  const pick = open.find((j) => String(j.j.id) === sp.job) ?? null;
  const status = (s: string) => (s === "Hired" ? "Hired 🎉" : s === "Archived" ? "Not taken forward" : "In process");
  return (
    <>
      <div className="ta-head"><h2>Internal jobs</h2></div>
      <div className="cols g2">
        <div>
          {open.map((j) => (
            <Link key={j.j.id} href={`/hire/refer?job=${j.j.id}`} className={`card hr-ij ${pick?.j.id === j.j.id ? "on" : ""}`}>
              <b>{j.j.title}</b><span className="muted small">{[j.dept, j.loc, EMP_TYPE[j.j.employmentType], j.j.experience].filter(Boolean).join(" · ")}</span>
              <span className="small">{j.j.openings - j.hired} opening{j.j.openings - j.hired === 1 ? "" : "s"} · posted {fD(j.j.createdAt.toISOString().slice(0, 10))}</span>
            </Link>
          ))}
          {!open.length ? <div className="card empty">No internal jobs are open right now.</div> : null}
        </div>
        <section className="card">
          {pick ? <>
            <div className="card-h"><h3>{pick.j.title}</h3><span className="muted small">{pick.j.code}</span></div>
            <div className="hr-desc">{pick.j.description || <span className="muted">No description.</span>}</div>
            <h3 style={{ margin: "16px 0 8px" }}>Refer someone</h3>
            <ReferForm key={pick.j.id} jobs={[{ id: pick.j.id, title: pick.j.title }]} />
          </> : <>
            <div className="card-h"><h3>Refer someone</h3></div>
            {open.length ? <ReferForm jobs={open.map((j) => ({ id: j.j.id, title: j.j.title }))} /> : <p className="muted">Nothing to refer for yet.</p>}
          </>}
        </section>
      </div>
      <section className="card" style={{ marginTop: 16 }}><div className="card-h"><h3>My referrals</h3><span className="count">{mine.length}</span></div>
        <table className="grid"><thead><tr><th>Candidate</th><th>Job</th><th>Referred on</th><th>Status</th></tr></thead><tbody>
          {mine.map(({ a, job }) => <tr key={a.id}><td>{a.firstName} {a.lastName}</td><td>{job}</td><td>{fD(a.createdAt.toISOString().slice(0, 10))}</td><td>{status(a.stage)}</td></tr>)}
          {!mine.length ? <tr><td colSpan={4} className="empty">You haven&apos;t referred anyone yet.</td></tr> : null}</tbody></table></section>
    </>
  );
}
