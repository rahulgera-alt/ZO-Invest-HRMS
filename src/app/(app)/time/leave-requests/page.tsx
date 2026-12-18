import Link from "next/link";
import { and, asc, desc, eq, gte, ilike, lte, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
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

/** Keka "Pending leave approvals": every leave request with filters, approve/reject in place. */
export default async function TimeLeave({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const db = await getDb();
  const status = STATUS.some((s) => s.value === sp.status) ? sp.status ?? "" : "";
  const mgr = alias(t.employees, "mgr");
  const actor = alias(t.employees, "actor");
  const conds = [ne(t.employees.status, "exited")];
  if (status === "") conds.push(eq(t.leaveRequests.status, "pending"));
  else if (status !== "all") conds.push(eq(t.leaveRequests.status, status as "approved"));
  if (Number(sp.dept)) conds.push(eq(t.employees.departmentId, Number(sp.dept)));
  if (Number(sp.loc)) conds.push(eq(t.employees.locationId, Number(sp.loc)));
  if (Number(sp.type)) conds.push(eq(t.leaveRequests.leaveTypeId, Number(sp.type)));
  if (ok(sp.from)) conds.push(gte(t.leaveRequests.toDate, sp.from!));
  if (ok(sp.to)) conds.push(lte(t.leaveRequests.fromDate, sp.to!));
  if (sp.q) conds.push(or(ilike(t.employees.displayName, `%${sp.q}%`), ilike(t.employees.code, `%${sp.q}%`), ilike(t.leaveRequests.note, `%${sp.q}%`))!);

  const [opts, types, rows] = await Promise.all([
    filterOptions(),
    db.select({ id: t.leaveTypes.id, name: t.leaveTypes.name }).from(t.leaveTypes).orderBy(asc(t.leaveTypes.sort)),
    db.select({
      r: t.leaveRequests, type: t.leaveTypes.name, name: t.employees.displayName, code: t.employees.code, empId: t.employees.id,
      dept: t.departments.name, loc: t.locations.name, mgrName: mgr.displayName, mgrStatus: mgr.status, actorName: actor.displayName,
    }).from(t.leaveRequests)
      .innerJoin(t.employees, eq(t.leaveRequests.employeeId, t.employees.id))
      .innerJoin(t.leaveTypes, eq(t.leaveRequests.leaveTypeId, t.leaveTypes.id))
      .leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id))
      .leftJoin(t.locations, eq(t.employees.locationId, t.locations.id))
      .leftJoin(mgr, eq(t.employees.managerId, mgr.id))
      .leftJoin(actor, eq(t.leaveRequests.decidedById, actor.id))
      .where(and(...conds))
      .orderBy(desc(t.leaveRequests.createdAt)),
  ]);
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
