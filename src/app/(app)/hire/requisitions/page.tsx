import Link from "next/link";
import { redirect } from "next/navigation";
import { deptMap, empMap, getCoreState, getLifecycleState } from "@/lib/api-store";
import { requireViewer } from "@/lib/auth/current";
import { hireLookups, isHireAdmin } from "@/lib/hire";
import { inr, REQ_STATUS } from "@/lib/hire-rules";
import { fD } from "@/lib/fmt";
import { RequisitionButton } from "@/components/hire/hire-ui";

export const metadata = { title: "Hire · Requisitions" };
const TABS = [["pending", "Pending approval"], ["approved", "Approved"], ["all", "All"]] as const;

export default async function Requisitions({ searchParams }: { searchParams: Promise<{ st?: string; new?: string }> }) {
  const v = await requireViewer();
  const admin = isHireAdmin(v);
  if (!admin && !v.isManager) redirect("/hire/refer");
  const sp = await searchParams;
  const st = TABS.find(([k]) => k === sp.st)?.[0] ?? (admin ? "pending" : "all");
  const [lc, core, lk] = await Promise.all([getLifecycleState(), getCoreState(), hireLookups()]);
  const em = empMap(core.employees), dm = deptMap(core.departments);
  const jobByReq = new Map(lc.jobs.filter((j) => j.requisitionId != null).map((j) => [j.requisitionId!, j]));
  const rows = [...lc.requisitions]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((r) => {
      const job = jobByReq.get(r.id);
      return {
        r,
        dept: r.departmentId ? dm.get(r.departmentId)?.name ?? null : null,
        by: em.get(r.requestedById)?.displayName ?? "—",
        hm: r.hiringManagerId ? em.get(r.hiringManagerId)?.displayName ?? null : null,
        jobId: job?.id ?? null,
        jobCode: job?.code ?? null,
      };
    });
  const mine = rows.filter(({ r }) => admin || r.requestedById === v.id || r.hiringManagerId === v.id);
  const list = mine.filter(({ r }) => st === "all" || r.status === st);
  return (
    <>
      <div className="ta-head"><h2>Requisitions</h2><div className="ta-head-r"><RequisitionButton key={sp.new ?? "x"} lk={lk} me={v.id} autoOpen={sp.new === "1"} /></div></div>
      <p className="muted small" style={{ marginTop: -6 }}>A requisition is approved headcount. Managers raise it, HR approves it, and an approved requisition turns into a job with “Start hiring”.</p>
      <div className="ta-sub">{TABS.map(([k, l]) => <Link key={k} href={`/hire/requisitions?st=${k}`} className={k === st ? "on" : ""}>{l} ({mine.filter(({ r }) => k === "all" || r.status === k).length})</Link>)}</div>
      <section className="card scroll-x"><table className="grid"><thead><tr><th>Requisition</th><th>Openings</th><th>Budget</th><th>Due</th><th>Requested by</th><th>Hiring manager</th><th>Status</th><th>Job</th></tr></thead><tbody>
        {list.map(({ r, dept, by: b, hm: h, jobId, jobCode }) => (
          <tr key={r.id}><td><Link href={`/hire/requisitions/${r.id}`}><b>{r.title}</b></Link><div className="muted small">#{r.id} · {dept ?? "No department"} · {r.kind === "backfill" ? "Backfill" : "New position"}</div></td>
            <td>{r.openings}</td><td>{r.budgetMin || r.budgetMax ? `${inr(r.budgetMin) || "—"} – ${inr(r.budgetMax) || "—"}` : "—"}</td><td>{fD(r.dueDate)}</td><td>{b}</td><td>{h ?? "—"}</td>
            <td><span className={`pill ${REQ_STATUS[r.status][1]}`}>{REQ_STATUS[r.status][0]}</span></td>
            <td>{jobId ? <Link href={`/hire/jobs/${jobId}`}>{jobCode}</Link> : admin && r.status === "approved" ? <Link className="btn pri sm" href={`/hire/jobs/new?req=${r.id}`}>Start hiring</Link> : "—"}</td></tr>
        ))}
        {!list.length ? <tr><td colSpan={8} className="empty">No requisitions here.</td></tr> : null}
      </tbody></table></section>
    </>
  );
}
