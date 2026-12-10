import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { buildDays, KIND_LABEL, type DayKind } from "@/lib/attendance";
import { daysInMonth, dowOf, DOW, monthEnd, monthLabel, monthStart, monthsBetween, todayIST, addDays, ymd } from "@/lib/dates";

export const metadata = { title: "Team attendance" };

const LEG: Partial<Record<DayKind, string>> = { present: "#4fc3c9", wfh: "#7aa7e0", on_duty: "#7aa7e0", leave: "#8f85d6", absent: "#e06c6c", holiday: "#e8a37a" };

const CODE: Record<DayKind, string> = { present: "P", wfh: "W", on_duty: "OD", leave: "L", absent: "A", holiday: "H", woff: "", today: "·", none: "" };

export default async function TeamAttendance({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const v = await requireViewer();
  if (!v.isManager && !v.isPeopleAdmin) redirect("/me/attendance");
  const today = todayIST();
  const months = monthsBetween(addDays(today, -330), today).reverse();
  const sp = await searchParams;
  const m = sp.m && months.includes(sp.m) ? sp.m : months[0];
  const db = await getDb();
  const people = await db.select({ id: t.employees.id, name: t.employees.displayName, doj: t.employees.dateOfJoining }).from(t.employees)
    .where(v.isPeopleAdmin ? ne(t.employees.status, "exited") : eq(t.employees.managerId, v.id)).orderBy(asc(t.employees.displayName));
  const end = monthEnd(m) > today ? today : monthEnd(m);
  const grid = await Promise.all(people.map(async (p) => {
    const start = p.doj && p.doj > monthStart(m) ? p.doj : monthStart(m);
    const rows = start <= end ? await buildDays(p.id, start, end) : [];
    return { p, byDate: new Map(rows.map((r) => [r.date, r])) };
  }));
  const [y, mo] = m.split("-").map(Number);
  const days = Array.from({ length: daysInMonth(y, mo) }, (_, i) => ymd(y, mo, i + 1));

  return (
    <>
      <div className="sec-title" style={{ marginTop: 0 }}>{v.isPeopleAdmin ? "Attendance · everyone" : "Team attendance"} <small>{monthLabel(m)} · hover a cell for times</small>
        {v.isPeopleAdmin ? <span className="right"><a className="btn out" href={`/api/export/attendance?m=${m}`}>Export {monthLabel(m)} CSV</a></span> : null}</div>
      <div className="card">
        <div className="att-head"><h3>{monthLabel(m)}</h3>
          <div className="seg">{months.slice(0, 8).map((mm) => <Link key={mm} href={`/team/attendance?m=${mm}`} className={mm === m ? "on" : ""}>{monthLabel(mm).slice(0, 3).toUpperCase()}</Link>)}</div>
        </div>
        <div className="card-b tgrid">
          <table>
            <thead>
              <tr><th style={{ textAlign: "left", padding: "0 12px" }}>Employee</th>
                {days.map((d) => <th key={d} className={dowOf(d) === 0 || dowOf(d) === 6 ? "we" : ""} title={DOW[dowOf(d)]}>{Number(d.slice(8))}</th>)}
                <th title="Present + WFH/OD days">P</th><th title="Leave days">L</th>
              </tr>
            </thead>
            <tbody>
              {grid.map(({ p, byDate }) => {
                let pres = 0, lv = 0;
                return (
                  <tr key={p.id}>
                    <td className="name"><Link href={`/me/attendance?emp=${p.id}&m=${m}`}>{p.name}</Link></td>
                    {days.map((d) => {
                      const r = byDate.get(d);
                      if (!r) return <td key={d} />;
                      if (["present", "wfh", "on_duty"].includes(r.kind)) pres++;
                      if (r.kind === "leave") lv += r.leave?.portion ?? 1;
                      return <td key={d} className={`c ${r.kind}`} data-tip={`${d.slice(8)} ${DOW[dowOf(d)]} · ${KIND_LABEL[r.kind]}${r.firstIn ? ` · ${r.firstIn.slice(0, 5)}–${r.lastOut?.slice(0, 5) ?? "?"}` : ""}${r.holiday ? ` · ${r.holiday}` : ""}`}>{CODE[r.kind]}</td>;
                    })}
                    <td><b>{pres}</b></td><td><b>{lv}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!grid.length ? <div className="empty">No one to show.</div> : null}
          <div className="legend" style={{ marginTop: 14 }}>
            {(["present", "wfh", "on_duty", "leave", "absent", "holiday"] as DayKind[]).map((k) => <span key={k}><i className={`k-${k}`} style={{ background: LEG[k] }} />{CODE[k]} · {KIND_LABEL[k]}</span>)}
          </div>
        </div>
      </div>
    </>
  );
}
