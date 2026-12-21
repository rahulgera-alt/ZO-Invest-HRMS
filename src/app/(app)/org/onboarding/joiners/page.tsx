import Link from "next/link";
import { and, eq, gte, inArray, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import { onboardingTasksFor } from "@/lib/onboarding";
import { addDays, todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { PersonLink } from "@/components/ui";
import { QuerySearch, QuerySelect } from "@/components/time/dash-filters";
import { filterOptions } from "../../exits/shared";

export const metadata = { title: "Onboarding · New joiners" };

/** Keka New Joiners: grouped by joining date (Pending = joined, tasks still open), with task progress. */
export default async function Joiners({ searchParams }: { searchParams: Promise<{ dept?: string; loc?: string; q?: string }> }) {
  const sp = await searchParams;
  const db = await getDb();
  const today = todayIST();
  const mgr = alias(t.employees, "mgr");
  const rows = await db.select({ e: t.employees, dept: t.departments.name, loc: t.locations.name, manager: mgr.displayName }).from(t.employees)
    .leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id)).leftJoin(t.locations, eq(t.employees.locationId, t.locations.id)).leftJoin(mgr, eq(t.employees.managerId, mgr.id))
    .where(and(inArray(t.employees.status, ["onboarding", "probation", "active"]), or(eq(t.employees.status, "onboarding"), gte(t.employees.dateOfJoining, addDays(today, -45)))));
  const [tasks, opts] = await Promise.all([onboardingTasksFor(rows.map((r) => r.e.id)), filterOptions()]);
  const q = (sp.q ?? "").toLowerCase();
  const list = rows.filter((r) => (r.e.status === "onboarding" || tasks.some((x) => x.task.employeeId === r.e.id && x.task.status !== "done"))
    && (!sp.dept || String(r.e.departmentId) === sp.dept) && (!sp.loc || String(r.e.locationId) === sp.loc) && (!q || r.e.displayName.toLowerCase().includes(q)))
    .sort((a, b) => (a.e.dateOfJoining ?? "").localeCompare(b.e.dateOfJoining ?? ""));
  const bucket = (d: string | null) => !d || d < today ? "Pending" : d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : d === addDays(today, 2) ? "Day after" : "Later";
  const groups = ["Pending", "Today", "Tomorrow", "Day after", "Later"];
  return (
    <>
      <div className="ta-head"><h2>New joiners</h2>
        <div className="ta-head-r">
          <QuerySelect name="dept" label="Department" options={opts.depts} allLabel="All departments" />
          <QuerySelect name="loc" label="Location" options={opts.locs} allLabel="All locations" />
          <QuerySearch placeholder="Search" />
          <Link href="/admin/people/new" className="btn out">+ Add employee directly</Link>
        </div></div>
      {groups.map((g) => {
        const items = list.filter((r) => bucket(r.e.dateOfJoining) === g);
        if (!items.length) return null;
        return (
          <section key={g} className="card" style={{ marginBottom: 14 }}>
            <div className="card-h"><h3>{g === "Pending" ? "Joined · tasks pending" : `Joining ${g.toLowerCase()}`}</h3><span className="count">{items.length}</span></div>
            <div className="scroll-x"><table className="grid">
              <thead><tr><th>Employee</th><th>Department · location</th><th>Joining date</th><th>Tasks</th><th>Contact</th><th /></tr></thead>
              <tbody>{items.map(({ e, dept, loc, manager }) => {
                const tk = tasks.filter((x) => x.task.employeeId === e.id);
                const late = tk.filter((x) => x.task.status !== "done" && x.task.dueDate < today).length;
                return (
                  <tr key={e.id}>
                    <td><PersonLink id={e.id} name={e.displayName} sub={`${e.designation ?? "—"} · ${e.code}`} /></td>
                    <td>{dept ?? "—"}<div className="muted small">{loc}{manager ? ` · reports to ${manager}` : ""}</div></td>
                    <td>{e.dateOfJoining ? fD(e.dateOfJoining) : "—"}</td>
                    <td>{tk.filter((x) => x.task.status === "done").length}/{tk.length} done{late ? <div className="neg small">{late} overdue</div> : null}</td>
                    <td className="small">{e.email ?? <span className="pill warn">No work email</span>}<div className="muted">{e.phone ?? e.personalEmail ?? ""}</div></td>
                    <td><Link className="btn out sm" href={`/org/onboarding/joiners/${e.id}`}>View tasks</Link></td>
                  </tr>
                );
              })}</tbody></table></div>
          </section>
        );
      })}
      {!list.length ? <div className="card empty">No new joiners. Hire a candidate from Preboarding, or add an employee directly.</div> : null}
    </>
  );
}
