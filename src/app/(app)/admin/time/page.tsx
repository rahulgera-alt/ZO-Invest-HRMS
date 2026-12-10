import Link from "next/link";
import { asc, desc, eq, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { getHolidays, getSettings } from "@/lib/settings";
import { fmtDay, todayIST } from "@/lib/dates";
import { fmtDateTime } from "@/components/ui";
import { SettingsForm, HolidayForm, DeleteHoliday, LeaveTypeForm, AdjustForm } from "@/components/time/admin-forms";

export const metadata = { title: "Time & leave settings" };

export default async function AdminTime() {
  await requirePeopleAdmin();
  const db = await getDb();
  const [settings, hol, types, people, credits, syncRow] = await Promise.all([
    getSettings(), getHolidays(),
    db.select().from(t.leaveTypes).orderBy(asc(t.leaveTypes.sort)),
    db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.displayName)),
    db.select({ c: t.leaveCredits, emp: t.employees.displayName, type: t.leaveTypes.name }).from(t.leaveCredits)
      .innerJoin(t.employees, eq(t.leaveCredits.employeeId, t.employees.id)).innerJoin(t.leaveTypes, eq(t.leaveCredits.leaveTypeId, t.leaveTypes.id))
      .orderBy(desc(t.leaveCredits.createdAt)).limit(20),
    db.select().from(t.settings).where(eq(t.settings.key, "cosec_last_sync")),
  ]);
  const sync = syncRow[0]?.value as { at: string; received: number; written: number; skippedLocked: number; unmatched: string[] } | undefined;
  const year = todayIST().slice(0, 4);

  return (
    <>
      <div className="sec-title" style={{ marginTop: 0 }}>Time &amp; leave settings <small>Shift rules, leave types, holidays and balance adjustments</small>
        <span className="right"><Link className="btn out" href="/team/attendance">Attendance grid</Link></span></div>

      <div className="cols g2" style={{ marginBottom: 16 }}>
        <section className="card"><div className="card-h"><h3>Shift &amp; attendance rules</h3></div><div className="card-b"><SettingsForm s={settings} /></div></section>
        <section className="card">
          <div className="card-h"><h3>COSEC biometric sync</h3></div>
          <div className="card-b" style={{ display: "grid", gap: 10 }}>
            {sync ? (
              <div className="small">Last sync <b>{fmtDateTime(sync.at)}</b>: {sync.received} rows received, {sync.written} days written, {sync.skippedLocked} regularized days kept.
                {sync.unmatched.length ? <div className="alert bad" style={{ marginTop: 8 }}>Not matched to anyone: {sync.unmatched.join(", ")}. Make the HRMS name match COSEC exactly; the device ID is remembered after the first match.</div> : null}</div>
            ) : <div className="alert info" style={{ margin: 0 }}>No COSEC sync yet. Punches come from the office relay script once it&apos;s set up (see README → COSEC).</div>}
            <div className="muted small">The relay runs on an office PC (the COSEC server is only reachable on the office network) and pushes daily punches every 15 minutes. Regularized days are never overwritten.</div>
          </div>
        </section>
      </div>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-h"><h3>Leave types</h3></div>
        <div className="card-b" style={{ paddingTop: 0 }}>{types.map((ty) => <LeaveTypeForm key={ty.id} ty={ty} />)}</div>
      </section>

      <div className="cols g2" style={{ marginBottom: 16 }}>
        <section className="card">
          <div className="card-h"><h3>Holidays {year}</h3></div>
          <div className="card-b" style={{ display: "grid", gap: 12 }}>
            <HolidayForm />
            <table className="grid">
              <tbody>
                {hol.list.filter((h) => h.date.startsWith(year) || h.date > `${year}-12-31`).map((h) => (
                  <tr key={h.id}><td style={{ whiteSpace: "nowrap" }}>{fmtDay(h.date, { weekday: "short", day: "2-digit", month: "short", year: "numeric" })}</td><td>{h.name}</td><td style={{ textAlign: "right" }}><DeleteHoliday id={h.id} name={h.name} /></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <div className="card-h"><h3>Balance adjustments</h3></div>
          <div className="card-b" style={{ display: "grid", gap: 14 }}>
            <AdjustForm people={people} types={types.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name }))} />
            {credits.length ? (
              <table className="grid">
                <thead><tr><th>Employee</th><th>Type</th><th>Days</th><th className="hide-sm">Reason</th></tr></thead>
                <tbody>{credits.map(({ c, emp, type }) => (
                  <tr key={c.id}><td>{emp}</td><td>{type}</td><td>{Number(c.days) > 0 ? "+" : ""}{c.days}{c.expiresOn ? <div className="muted small">expires {fmtDay(c.expiresOn)}</div> : null}</td><td className="hide-sm small">{c.reason}</td></tr>
                ))}</tbody>
              </table>
            ) : <div className="muted small">No adjustments yet. Comp-offs approved in the Inbox also appear here.</div>}
          </div>
        </section>
      </div>
    </>
  );
}
