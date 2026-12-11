import { asc, eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { getHolidays, getSettings } from "@/lib/settings";
import { fmtDay, todayIST } from "@/lib/dates";
import { fmtDateTime } from "@/components/ui";
import { SettingsForm, HolidayForm, DeleteHoliday, LeaveTypeForm } from "@/components/time/admin-forms";

export const metadata = { title: "Time & leave settings" };

export default async function AdminTime() {
  await requirePeopleAdmin();
  const db = await getDb();
  const [settings, hol, types, syncRow] = await Promise.all([
    getSettings(), getHolidays(),
    db.select().from(t.leaveTypes).orderBy(asc(t.leaveTypes.sort)),
    db.select().from(t.settings).where(eq(t.settings.key, "cosec_last_sync")),
  ]);
  const sync = syncRow[0]?.value as { at: string; received: number; written: number; skippedLocked: number; unmatched: string[] } | undefined;
  const year = todayIST().slice(0, 4);

  return (
    <>
      <div className="sec-title" style={{ marginTop: 0 }}>Time &amp; leave settings <small>Shift rules, leave types, holidays and balance adjustments</small>
</div>

      <div className="cols g2" style={{ marginBottom: 16, alignItems: "start" }}>
        <section className="card"><div className="card-h"><h3>Shift &amp; attendance rules</h3></div><div className="card-b"><SettingsForm s={settings} /></div></section>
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
      </div>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-h"><h3>Leave types</h3></div>
        <div className="card-b" style={{ paddingTop: 0 }}>{types.map((ty) => <LeaveTypeForm key={ty.id} ty={ty} />)}</div>
      </section>

      <section className="card cosec">
        <div className="cosec-h"><h3>COSEC biometric sync</h3>
          {sync ? <span className="pill Approved">Last sync {fmtDateTime(sync.at)}</span> : <span className="pill Pending">Not connected yet</span>}</div>
        <p>{sync ? `${sync.received} rows received, ${sync.written} days written, ${sync.skippedLocked} regularized days kept.` : "Office punches will appear here once the relay on the office PC is running."}</p>
        {sync?.unmatched.length ? <p className="cosec-bad">Not matched: {sync.unmatched.join(", ")}. Make the HRMS name match COSEC exactly.</p> : null}
      </section>
    </>
  );
}
