import Link from "next/link";
import { deptMap, empMap, getCoreState, getTimeLeaveState, locMap } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { fD, plural } from "@/lib/fmt";
import { filterOptions } from "@/lib/time-dash";
import { DashFilters, DashHead } from "@/components/time/dash-ui";
import { QuerySearch, QuerySelect } from "@/components/time/dash-filters";
import { DecideButtons } from "@/components/time/decide";

export const metadata = { title: "Leave requests" };

type SP = { dept?: string; loc?: string; type?: string; status?: string; from?: string; to?: string; q?: string; page?: string };
const STATUS = [
  { value: "", label: "Pending" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" }, { value: "recorded", label: "Recorded (no approval)" }, { value: "all", label: "All statuses" },
];
const PAGE = 25;
const ok = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export default async function TimeLeave({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const status = STATUS.some((s) => s.value === sp.status) ? sp.status ?? "" : "";
  const [opts, core, tl] = await Promise.all([filterOptions(), getCoreState(), getTimeLeaveState()]);
  const em = empMap(core.employees), dm = deptMap(core.departments), lm = locMap(core.locations);
  const ltMap = new Map(tl.leaveTypes.map((x) => [x.id, x]));
  const types = [...tl.leaveTypes].sort((a, b) => a.sort - b.sort).map((x) => ({ id: x.id, name: x.name }));
  const qLower = (sp.q ?? "").toLowerCase();

  const rows = tl.leaveRequests
    .map((r) => {
      const emp = em.get(r.employeeId);
      if (!emp || emp.status === "exited") return null;
      const mgr = emp.managerId ? em.get(emp.managerId) : undefined;
      const actor = r.decidedById ? em.get(r.decidedById) : undefined;
      return {
        r, type: ltMap.get(r.leaveTypeId)?.name ?? "Leave", name: emp.displayName, code: emp.code, empId: emp.id,
        deptId: emp.departmentId, locId: emp.locationId,
        dept: emp.departmentId ? dm.get(emp.departmentId)?.name ?? null : null,
        loc: emp.locationId ? lm.get(emp.locationId)?.name ?? null : null,
        mgrName: mgr?.displayName ?? null, mgrStatus: mgr?.status ?? null, actorName: actor?.displayName ?? null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => {
      if (!x) return false;
      if (status === "" && x.r.status !== "pending") return false;
      if (status !== "" && status !== "all" && x.r.status !== status) return false;
      if (sp.dept && x.deptId !== sp.dept) return false;
      if (sp.loc && x.locId !== sp.loc) return false;
      if (sp.type && x.r.leaveTypeId !== sp.type) return false;
      if (ok(sp.from) && x.r.toDate < sp.from!) return false;
      if (ok(sp.to) && x.r.fromDate > sp.to!) return false;
      if (qLower && !`${x.name} ${x.code} ${x.r.note ?? ""}`.toLowerCase().includes(qLower)) return false;
      return true;
    })
    .sort((a, b) => b.r.createdAt.getTime() - a.r.createdAt.getTime());

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);
  const pageHref = (n: number) => {
    const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
    q.set("page", String(n));
    return `/time/leave-requests?${q.toString()}`;
  };
  const dates = (r: typeof rows[number]["r"]) => r.fromDate === r.toDate
    ? `${fD(r.fromDate)}${Number(r.days) === 0.5 ? ` (${r.fromSession})` : ""}`
    : `${fD(r.fromDate)} – ${fD(r.toDate)}`;
  const label = STATUS.find((s) => s.value === status)!.label;

  return (
    <div className="ta">
      <DashHead title={status === "" ? "Pending leave approvals" : `Leave requests · ${label}`} />
      <div className="card lv-f">
        <DashFilters depts={opts.depts} locs={opts.locs} />
        <QuerySelect name="type" label="Leave Type" allLabel="All Leave Types" options={types.map((x) => ({ value: String(x.id), label: x.name }))} />
        <QuerySelect name="status" label="Leave Status" options={STATUS} />
        <DashFilters from={sp.from ?? ""} to={sp.to ?? ""} showRange />
        <QuerySearch placeholder="Search name, code or note" />
      </div>
      <section className="card">
        <div className="lv-bar"><span className="muted">Total: {rows.length}</span></div>
        <div className="scroll-x">
          <table className="grid ta-table lv-t">
            <thead><tr><th>Employee</th><th>Employee number</th><th>Department</th><th>Location</th><th>Leave dates</th><th>Leave type</th><th>Request status</th><th>Last action by</th><th>Next approver</th><th>Leave note</th><th>Actions</th></tr></thead>
            <tbody>{shown.map((x) => {
              const r = x.r;
              const next = r.status !== "pending" ? "—" : x.mgrName && x.mgrStatus !== "exited" ? x.mgrName : "HR / Admin";
              const summary = `${x.type} · ${dates(r)} (${plural(Number(r.days), "day")})`;
              return (
                <tr key={r.id}>
                  <td><Link href={`/me/leave?emp=${x.empId}`}>{x.name}</Link><small>{x.dept ?? "—"}</small></td>
                  <td>{x.code}</td><td>{x.dept ?? "—"}</td><td>{x.loc ?? "—"}</td>
                  <td>{dates(r)}<small>{plural(Number(r.days), "Day")}</small></td>
                  <td>{x.type}<small>Requested on {fD(istDay(r.createdAt))}</small></td>
                  <td><span className={`pill ${r.status === "approved" || r.status === "recorded" ? "Approved" : r.status === "pending" ? "Pending" : "Rejected"}`}>{r.status[0].toUpperCase() + r.status.slice(1)}</span></td>
                  <td>{x.actorName && r.decidedAt ? <>{x.actorName}<small>on {fD(istDay(r.decidedAt))}</small></> : <span className="muted">Not available</span>}</td>
                  <td>{next}</td>
                  <td><div className="clamp" title={r.note ?? ""}>{r.note || <span className="muted">—</span>}</div></td>
                  <td>{r.status === "pending" ? <DecideButtons compact kind="leave" id={r.id} who={x.name} what="leave" summary={summary} /> : <span className="muted">—</span>}</td>
                </tr>
              );
            })}</tbody>
          </table>
          {!rows.length ? <div className="empty">{status === "" ? "No leave waiting for approval." : "No leave requests match these filters."}</div> : null}
        </div>
        {pages > 1 ? (
          <div className="lh-p">
            {page > 1 ? <Link href={pageHref(page - 1)}>‹ Prev</Link> : null}
            <span>Page {page} of {pages}</span>
            {page < pages ? <Link href={pageHref(page + 1)}>Next ›</Link> : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
