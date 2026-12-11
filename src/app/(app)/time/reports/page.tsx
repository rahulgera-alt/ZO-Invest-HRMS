import Link from "next/link";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { monthLabel, todayIST } from "@/lib/dates";

export const metadata = { title: "Time Attend · Reports" };

/** Downloadable reports. Each is a CSV that opens in Excel or Google Sheets. */
export default async function TimeReports() {
  await requirePeopleAdmin();
  const cur = todayIST().slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(`${cur}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - i);
    return d.toISOString().slice(0, 7);
  });
  return (
    <div className="ta">
      <div className="ta-head"><h2>Reports</h2></div>
      <div className="ta-reports">
        <section className="card ta-rep">
          <h3>Monthly attendance register</h3>
          <p>Every employee × every day of the month: status, first in, last out and hours.</p>
          <form action="/api/export/attendance" method="get" className="ta-rep-f">
            <select name="m" className="inp" defaultValue={cur} aria-label="Month">
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
            <button className="btn">Download CSV</button>
          </form>
        </section>
        <section className="card ta-rep">
          <h3>Employee master</h3>
          <p>Codes, names, emails, department, location, manager and joining dates.</p>
          <div className="ta-rep-f"><a className="btn" href="/api/export/people">Download CSV</a></div>
        </section>
        <section className="card ta-rep">
          <h3>Employee-wise attendance &amp; leave</h3>
          <p>On-screen tables for any date range, filterable by department and location.</p>
          <div className="ta-rep-f">
            <Link className="btn out" href="/time/dashboard?tab=attendance-analytics">Attendance table</Link>
            <Link className="btn out" href="/time/dashboard?tab=leave-analytics">Leave table</Link>
          </div>
        </section>
      </div>
    </div>
  );
}
