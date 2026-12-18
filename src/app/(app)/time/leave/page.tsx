import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { pendingYearEnd, planMembers, yearEnd } from "@/lib/leave-year-end";
import { todayIST } from "@/lib/dates";
import { PolicyList } from "@/components/time/policy-ui";
import { AddLeavePlan, AssignPeople, LeavePlanTools, PlanTypes, YearEndReview } from "@/components/time/leave-plan-ui";

export const metadata = { title: "Leave Plans" };

/** Keka "Leave Plans": groups of leave types with quotas, assigned to employees. */
export default async function LeavePlans({ searchParams }: { searchParams: Promise<{ p?: string; tab?: string; y?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const db = await getDb();
  const [{ plans, people }, pending, types] = await Promise.all([planMembers(), pendingYearEnd(), db.select().from(t.leaveTypes).where(eq(t.leaveTypes.active, 1)).orderBy(asc(t.leaveTypes.sort))]);
  const cur = plans.find((p) => p.id === Number(sp.p)) ?? plans.find((p) => p.isDefault) ?? plans[0];
  const tab = sp.tab === "employees" || sp.tab === "year-end" ? sp.tab : "configuration";
  const members = cur ? people.filter((e) => e.planId === cur.id) : [];
  const thisYear = Number(todayIST().slice(0, 4));
  const year = Number(sp.y) === thisYear || Number(sp.y) === thisYear - 1 ? Number(sp.y) : pending.some((x) => x.id === cur?.id) ? thisYear - 1 : thisYear;
  const ye = cur && tab === "year-end" ? await yearEnd(cur.id, year) : null;
  const href = (k: string) => `/time/leave?p=${cur?.id}${k === "configuration" ? "" : `&tab=${k}`}`;
  return (
    <>
      {pending.length ? (
        <div className="lp-ban" role="status"><b>Year-end processing pending for {pending.map((p) => p.name).join(", ")}</b>
          <p>Process {pending[0].year} so that carry forwards, encashments and new balances are correct.</p>
          <Link href={`/time/leave?p=${pending[0].id}&tab=year-end&y=${pending[0].year}`}>View details</Link></div>
      ) : null}
      <div className="ta-head"><div><h2>Leave plans</h2><p className="muted tp-subt">Configure leave plans for various groups of employees</p></div><AddLeavePlan /></div>
      {!cur ? <div className="card empty">No leave plans yet. Add one to start.</div> : (
        <div className="tp">
          <PolicyList base="/time/leave" heading="Leave plans" current={cur.id} items={plans.map((p) => ({ id: p.id, name: p.name, count: people.filter((e) => e.planId === p.id).length, isDefault: !!p.isDefault }))} />
          <section className="card tp-main">
            <div className="tp-hd">
              <div><h3>{cur.name}{cur.isDefault ? <em>DEFAULT</em> : null}</h3><p className="muted">Jan – Dec{cur.description ? ` · ${cur.description}` : ""}</p></div>
              <LeavePlanTools key={cur.id} plan={{ id: cur.id, name: cur.name, description: cur.description ?? "" }} isDefault={!!cur.isDefault} count={members.length} />
            </div>
            <div className="ta-sub tp-tabs">
              {[["configuration", "Configuration"], ["employees", `Employees (${members.length})`], ["year-end", "Year End Processing"]].map(([k, label]) => <Link key={k} href={href(k)} className={tab === k ? "on" : ""}>{label}</Link>)}
            </div>
            {tab === "employees" ? (
              <>
                <div className="lp-bar"><AssignPeople planId={cur.id} planName={cur.name} others={people.filter((e) => e.planId !== cur.id).map((e) => ({ id: e.id, name: e.name, code: e.code, plan: plans.find((p) => p.id === e.planId)?.name ?? "no plan" }))} /></div>
                {members.length ? (
                  <table className="grid ta-table"><thead><tr><th>Employee</th><th>Employee number</th></tr></thead>
                    <tbody>{members.map((e) => <tr key={e.id}><td><Link href={`/people/${e.id}`}>{e.name}</Link><small>{e.title}</small></td><td>{e.code}</td></tr>)}</tbody></table>
                ) : <div className="empty">Nobody is on this plan yet.</div>}
              </>
            ) : ye ? (
              <>
                <div className="lp-bar lp-yrs">{[thisYear, thisYear - 1].map((y) => <Link key={y} href={`${href("year-end")}&y=${y}`} className={y === year ? "on" : ""}>{y}</Link>)}</div>
                <YearEndReview key={`${cur.id}-${year}`} planId={cur.id} year={year} {...ye} />
              </>
            ) : (
              <PlanTypes key={cur.id} planId={cur.id} people={members.length}
                available={types.filter((x) => !cur.types.some((y) => y.type.id === x.id)).map((x) => ({ id: x.id, name: x.name, code: x.code }))}
                rows={cur.types.map(({ pt, type }) => ({
                  id: pt.id, name: type.name, code: type.code, kind: type.kind, active: !!type.active, configured: !!pt.configured, accrual: pt.accrual, quota: Number(pt.quota),
                  deductsAbsence: !!pt.deductsAbsence, sandwich: !!pt.sandwich, allowHalfDay: !!pt.allowHalfDay, allowNegative: !!pt.allowNegative, requiresApproval: !!pt.requiresApproval,
                  yearEnd: pt.yearEnd, yearEndCap: pt.yearEndCap == null ? null : Number(pt.yearEndCap),
                }))} />
            )}
          </section>
        </div>
      )}
    </>
  );
}
