import Link from "next/link";
import { and, eq, gte, inArray, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { closeDueExits, listExits } from "@/lib/exits";
import { startDueJoiners } from "@/lib/onboarding";
import { regStatus } from "@/lib/org-reports";
import { addDays, todayIST } from "@/lib/dates";
import { fD, MON } from "@/lib/fmt";
import { Avatar } from "@/components/ui";

export const metadata = { title: "Org dashboard" };

export default async function OrgDashboard({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  await Promise.all([closeDueExits(), startDueJoiners()]);
  const sp = await searchParams;
  const span = [7, 14, 30].includes(Number(sp.d)) ? Number(sp.d) : 14;
  const db = await getDb();
  const today = todayIST();
  const month = today.slice(0, 7);
  const since = addDays(today, -(span - 1));
  const [emps, logins, pend, onb, exitT, cands, exits] = await Promise.all([
    db.select({ e: t.employees, dept: t.departments.name, loc: t.locations.name, cred: t.credentials.updatedAt, last: t.credentials.lastLoginAt }).from(t.employees)
      .leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id)).leftJoin(t.locations, eq(t.employees.locationId, t.locations.id)).leftJoin(t.credentials, eq(t.credentials.employeeId, t.employees.id)),
    db.select({ at: t.auditLog.at, who: t.auditLog.actorId }).from(t.auditLog).where(and(eq(t.auditLog.action, "LOGIN"), gte(t.auditLog.at, new Date(`${since}T00:00:00+05:30`)))),
    db.select({ kind: t.inboxItems.kind }).from(t.inboxItems).where(eq(t.inboxItems.status, "pending")),
    db.select({ id: t.onboardingTasks.id }).from(t.onboardingTasks).where(ne(t.onboardingTasks.status, "done")),
    db.select({ id: t.exitTasks.id }).from(t.exitTasks).innerJoin(t.exits, eq(t.exitTasks.exitId, t.exits.id)).where(and(ne(t.exitTasks.status, "done"), inArray(t.exits.status, ["in_progress", "exited"]))),
    db.select({ id: t.candidates.id }).from(t.candidates).where(inArray(t.candidates.stage, ["preboarding", "offer_released", "offer_accepted"])),
    listExits(inArray(t.exits.status, ["under_review", "in_progress", "exited"])),
  ]);
  const cur = emps.filter((x) => x.e.status !== "exited");
  const joinedM = emps.filter((x) => x.e.dateOfJoining?.slice(0, 7) === month && x.e.dateOfJoining <= today).length;
  const leftM = emps.filter((x) => x.e.exitDate?.slice(0, 7) === month && x.e.status === "exited").length;
  const reg = { Registered: 0, "Not invited": 0, "Yet to register": 0 } as Record<string, number>;
  for (const x of cur) reg[regStatus(x)]++;
  const count = (p: string) => pend.filter((x) => x.kind.startsWith(p)).length;
  const actions = [
    { n: onb.length, l: "Onboarding tasks", href: "/org/onboarding/tasks", c: "var(--teal)" },
    { n: exitT.length, l: "Exit tasks", href: "/org/exits/tasks", c: "var(--pri)" },
    { n: exits.filter((x) => x.x.status === "under_review").length, l: "Exit reviews", href: "/org/exits/process", c: "var(--bad)" },
    { n: count("leave."), l: "Leave approvals", href: "/time/approvals?g=leave", c: "var(--warn)" },
    { n: count("attendance."), l: "Attendance requests", href: "/time/approvals?g=attendance", c: "var(--wfh-ink)" },
    { n: count("people."), l: "Profile tasks", href: "/inbox?g=people", c: "var(--ok)" },
  ];
  const daysL = Array.from({ length: span }, (_, i) => addDays(since, i));
  const perDay = daysL.map((d) => ({ d, n: new Set(logins.filter((l) => l.at.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === d).map((l) => l.who)).size }));
  const max = Math.max(1, ...perDay.map((x) => x.n));
  const hires = emps.filter((x) => x.e.dateOfJoining && x.e.dateOfJoining >= addDays(today, -30) && x.e.status !== "exited").sort((a, b) => b.e.dateOfJoining!.localeCompare(a.e.dateOfJoining!));
  const recentExits = exits.filter((x) => x.x.status !== "under_review").sort((a, b) => b.x.lastWorkingDay.localeCompare(a.x.lastWorkingDay)).slice(0, 6);
  const R = (key: string, l: string) => <Link href={`/org/dashboard/reports/${key}`}>{l}</Link>;
  return (
    <div className="od">
      <div className="od-l">
        <section className="card card-b">
          <h3 className="od-h">Employees</h3>
          <div className="od-hc">
            <div><b>{cur.length}</b> <span className="od-delta"><i className="up">▲ {joinedM}</i> <i className="dn">▼ {leftM}</i></span><small>Total headcount</small></div>
            <Link href="/org/dashboard/reports/registered"><b>{reg.Registered}</b><small>Registered</small></Link>
            <Link href="/org/dashboard/reports/registered"><b>{reg["Not invited"]}</b><small>Not invited</small></Link>
            <Link href="/org/dashboard/reports/registered"><b>{reg["Yet to register"]}</b><small>Yet to register</small></Link>
          </div>
        </section>
        <section className="card card-b od-links">
          <h3 className="od-h">Quicklinks</h3>
          <div className="od-grid">
            <Link href="/org/add-employee">+ New employee</Link><Link href="/org">Org directory</Link>
            <Link href="/org/onboarding">+ New candidate (preboarding)</Link><Link href="/org/tree">Org tree</Link>
            <Link href="/org/exits/process">Exit process</Link><Link href="/org/onboarding/joiners">New joiners</Link>
            <Link href="/hire/jobs">Hire · Jobs</Link><Link href="/hire/requisitions">Requisitions</Link>
          </div>
          <h3 className="od-h">Quick reports</h3>
          <div className="od-grid">
            {R("all-employees", "All employees")}{R("employees", "Employee master details")}
            {R("registered", "Registered employees")}{R("probation", "Employees in probation")}
            {R("incomplete-profiles", "Incomplete profiles")}{R("notice-period", "Employees in notice period")}
          </div>
          <h3 className="od-h">Other reports</h3>
          <div className="od-grid">
            {R("attrition", "Attrition employee report")}{R("attrition-summary", "Attrition summary by month")}
            {R("exit-requests", "Resignations and exit requests")}{R("exit-tasks", "Exit tasks")}
            {R("exit-survey", "Exit survey responses")}{R("exit-communications", "Exit communications log")}
            {R("new-hires", "New hires")}{R("preboarding", "Preboarding candidates")}
          </div>
          <p className="muted small" style={{ margin: "14px 0 0" }}>Explore more reports <Link href="/org/dashboard/reports">here</Link>.</p>
        </section>
      </div>
      <div className="od-r">
        <section className="card card-b">
          <h3 className="od-h">Pending actions</h3>
          <div className="od-pend">{actions.map((a) => <Link key={a.l} href={a.href}><b style={{ color: a.n ? a.c : undefined }}>{a.n}</b><small>{a.l}</small></Link>)}
            <Link href="/org/onboarding"><b>{cands.length}</b><small>Candidates in preboarding</small></Link></div>
        </section>
        <section className="card">
          <div className="card-h"><h3>Employee login summary</h3>
            <div className="seg">{[7, 14, 30].map((d) => <Link key={d} href={`/org/dashboard?d=${d}`} className={`btn sm ${d === span ? "pri" : "out"}`} style={{ borderRadius: 0 }}>{d} days</Link>)}</div></div>
          <div className="ex-chart od-login" role="img" aria-label={`People who signed in each day, last ${span} days`}>
            {perDay.map((x) => <div key={x.d} className="col"><span className="od-v">{x.n}</span><div className="bars"><div className="bar k" style={{ height: `${(x.n / max) * 110}px`, width: span > 14 ? 8 : 16 }} data-tip={`${x.n} on ${fD(x.d)}`} /></div><small>{x.d.slice(8)} {MON[Number(x.d.slice(5, 7)) - 1]}</small></div>)}
          </div>
        </section>
        <div className="cols g2">
          <section className="card">
            <div className="card-h"><h3>New hires <span className="muted">({hires.length})</span></h3><Link href="/org/onboarding/joiners" className="small">View all</Link></div>
            {hires.length ? hires.slice(0, 6).map((x) => <Link key={x.e.id} href={`/people/${x.e.id}`} className="od-p"><Avatar name={x.e.displayName} size="sm" /><span><b>{x.e.displayName}</b><small>{[x.dept, x.loc].filter(Boolean).join(" · ")}</small></span><time>{fD(x.e.dateOfJoining!)}</time></Link>)
              : <div className="card-b"><div className="od-empty">No new hires in the last 30 days.</div></div>}
          </section>
          <section className="card">
            <div className="card-h"><h3>Exits <span className="muted">({exits.filter((x) => x.x.status !== "under_review").length})</span></h3><Link href="/org/exits/process?st=in_progress" className="small">View all</Link></div>
            {recentExits.length ? recentExits.map((x) => <Link key={x.x.id} href={`/org/exits/${x.x.id}`} className="od-p"><Avatar name={x.name} size="sm" /><span><b>{x.name}</b><small>{[x.dept, x.loc].filter(Boolean).join(" · ")}</small></span><time className="neg">{fD(x.x.lastWorkingDay)}</time></Link>)
              : <div className="card-b"><div className="od-empty">No exits yet.</div></div>}
          </section>
        </div>
      </div>
    </div>
  );
}
