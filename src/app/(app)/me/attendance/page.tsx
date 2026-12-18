import Link from "next/link";
import { and, eq, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { resolveTarget } from "@/lib/target";
import { buildDays } from "@/lib/attendance";
import { leaveView } from "@/lib/leave-view";
import { addDays, dowOf, monthEnd, monthStart, monthsBetween, secs } from "@/lib/dates";
import { REQUEST_KIND_NAME } from "@/lib/att-constants";
import { clockAccess, policyFor } from "@/lib/time-policy";
import { requestRules } from "@/lib/policy-config";
import { MON, MONL, hmin, t12 } from "@/lib/fmt";
import { I } from "@/components/icons";
import { PreviewBar } from "@/components/time/me-header";
import { AttLog, type AttRow } from "@/components/time/att-log";
import { ApplyLeaveProvider } from "@/components/time/apply-leave";
import { AttActions, AttStats, AttTimings } from "@/components/time/att-overview";

export const metadata = { title: "Attendance" };

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ emp?: string; m?: string; view?: string; p?: string }> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const { emp, self } = await resolveTarget(v, sp.emp);
  const lv = await leaveView(v, emp);
  const { settings, today } = lv;
  const doj = emp.dateOfJoining ?? addDays(today, -180);
  const earliest = doj > addDays(today, -365) ? doj : addDays(today, -365);
  const months = monthsBetween(earliest, today).reverse();
  const key = sp.m && (sp.m === "30d" || months.includes(sp.m)) ? sp.m : "30d";
  const view = sp.view === "cal" ? "cal" : "list";
  const start0 = key === "30d" ? addDays(today, -29) : monthStart(key);
  const start = start0 < doj ? doj : start0;
  const end = key === "30d" || monthEnd(key) > today ? today : monthEnd(key);
  // calendar view always shows a whole month
  const calMonth = key === "30d" ? today.slice(0, 7) : key;
  const [rows, calRows] = await Promise.all([
    buildDays(emp.id, start, end),
    view === "cal" && key === "30d" ? buildDays(emp.id, monthStart(calMonth) < doj ? doj : monthStart(calMonth), today) : Promise.resolve(null),
  ]);
  const shift: [number, number] = [secs(settings.shiftStart)! / 60, secs(settings.shiftEnd)! / 60];
  const shiftLabel = `${t12(settings.shiftStart).replace(":00 ", " ")} - ${t12(settings.shiftEnd).replace(":00 ", " ")}`;
  const toRow = (r: (typeof rows)[number]): AttRow => ({
    date: r.date, dow: r.dow, kind: r.kind, remark: r.remark, note: r.note, firstIn: r.firstIn, lastOut: r.lastOut, punches: r.punches,
    holiday: r.holiday, isToday: r.isToday, isOff: r.isOff, isFuture: r.date > today, grossMin: r.grossMin, effMin: r.effMin, breakMin: r.breakMin,
    lateMin: r.lateMin, segments: r.segments, incomplete: r.incomplete, locked: r.locked, leave: r.leave,
    pending: r.requests.filter((x) => x.status === "pending").map((x) => ({ id: x.id, label: REQUEST_KIND_NAME[x.kind] })),
  });
  const shown = (calRows ?? rows).map(toRow);

  // stats (Apps Script attStats)
  const st = { present: 0, wfh: 0, leave: 0, absent: 0, late: 0, inN: 0, gSum: 0, gN: 0 };
  for (const r of rows) {
    if (r.kind === "present") st.present++;
    if (r.kind === "wfh" || r.kind === "on_duty") st.wfh++;
    if (r.kind === "leave") st.leave++;
    if (r.kind === "absent") st.absent++;
    if (r.firstIn) { st.inN++; if ((r.lateMin ?? 0) > 0) st.late++; }
    if (r.grossMin) { st.gSum += r.grossMin; st.gN++; }
  }
  // ── Keka overview row: Attendance Stats (Me vs My Team), Timings, Actions ──
  const dow = dowOf(today); // 0 = Sunday
  const thisMon = addDays(today, -((dow + 6) % 7));
  const prevMonth = monthsBetween(addDays(monthStart(today.slice(0, 7)), -1), addDays(monthStart(today.slice(0, 7)), -1))[0];
  const PERIODS = {
    lw: { label: "Last Week", from: addDays(thisMon, -7), to: addDays(thisMon, -1) },
    tw: { label: "This Week", from: thisMon, to: today },
    tm: { label: "This Month", from: monthStart(today.slice(0, 7)), to: today },
    lm: { label: "Last Month", from: monthStart(prevMonth), to: monthEnd(prevMonth) },
  } as const;
  const pk = (sp.p && sp.p in PERIODS ? sp.p : "lw") as keyof typeof PERIODS;
  const per = PERIODS[pk];
  const db = await getDb();
  const reports = await db.select({ id: t.employees.id }).from(t.employees).where(and(eq(t.employees.managerId, emp.id), eq(t.employees.status, "active")));
  const peers = reports.length || !emp.managerId ? [] : await db.select({ id: t.employees.id }).from(t.employees)
    .where(and(eq(t.employees.managerId, emp.managerId), eq(t.employees.status, "active"), ne(t.employees.id, emp.id)));
  const teamIds = (reports.length ? reports : peers).map((x) => x.id);
  const statOf = (ds: Awaited<ReturnType<typeof buildDays>>) => {
    const g = ds.filter((d) => d.grossMin), ins = ds.filter((d) => d.firstIn);
    return { avgMin: g.length ? Math.round(g.reduce((a, d) => a + d.grossMin!, 0) / g.length) : null, onTime: ins.length ? Math.round((100 * ins.filter((d) => (d.lateMin ?? 0) <= 0).length) / ins.length) : null, days: g.length };
  };
  const clamp = (from: string) => (from < doj ? doj : from);
  const [meDays, teamDays, [policy]] = await Promise.all([
    buildDays(emp.id, clamp(per.from), per.to),
    Promise.all(teamIds.map((id) => buildDays(id, per.from, per.to))),
    db.select({ id: t.documents.id }).from(t.documents).where(and(eq(t.documents.title, "Leave & Attendance Policy"), eq(t.documents.active, 1))).limit(1),
  ]);
  const todayRow = rows.find((r) => r.isToday);
  const lastPunch = todayRow?.punches.at(-1)?.[1];
  const hrefP = (p: string) => { const q = new URLSearchParams(); if (!self) q.set("emp", String(emp.id)); if (key !== "30d") q.set("m", key); if (view === "cal") q.set("view", "cal"); if (p !== "lw") q.set("p", p); const s = q.toString(); return `/me/attendance${s ? `?${s}` : ""}`; };

  const title = key === "30d" ? "Last 30 Days" : `${MONL[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  const base = (o: { m?: string; view?: string }) => {
    const q = new URLSearchParams();
    if (!self) q.set("emp", String(emp.id));
    const m = o.m ?? key; if (m !== "30d") q.set("m", m);
    const vw = o.view ?? view; if (vw === "cal") q.set("view", "cal");
    const s = q.toString();
    return `/me/attendance${s ? `?${s}` : ""}`;
  };

  const rules = requestRules(await policyFor(emp.id));
  const clock = self ? await clockAccess(emp.id) : null;
  return (
    <ApplyLeaveProvider p={lv.apply}>
      <PreviewBar name={emp.displayName} self={self} admin={v.isPeopleAdmin} tab="attendance" />
      <div className="ao">
        <div><div className="ao-t">Attendance Stats</div>
          <AttStats me={statOf(meDays)} team={teamIds.length ? statOf(teamDays.flat()) : null} teamLabel={reports.length ? "My Team" : "Team"}
            period={pk} periods={Object.entries(PERIODS).map(([k, x]) => ({ key: k, label: x.label }))} hrefFor={Object.fromEntries(Object.keys(PERIODS).map((k) => [k, hrefP(k)]))}
            tip={`${per.label}: ${per.from} to ${per.to}. Avg hrs/day = average of Last OUT − First IN on days with punches. On time = first IN by ${t12(settings.shiftStart).replace(":00 ", " ")}${settings.graceMinutes ? ` + ${settings.graceMinutes} min grace` : ""}. ${reports.length ? "My Team = your direct reports." : "Team = colleagues with the same manager."}`} />
        </div>
        <div><div className="ao-t">Timings</div>
          <AttTimings offs={settings.weeklyOffs} start={shift[0]} end={shift[1]} breakMin={settings.breakMinutes} todayIdx={dow} />
        </div>
        <div><div className="ao-t">Actions</div>
          <AttActions policyHref={policy ? `/org/documents/${policy.id}` : "/org/documents"} clock={clock} next={lastPunch === "IN" ? "OUT" : "IN"} />
        </div>
      </div>
      <div className="sec-title">Attendance Log <small>Shift {shiftLabel.replace(" - ", " – ")} · {emp.displayName}</small></div>
      <div className="card" id="attCard">
        <div className="att-head"><h3>{title}</h3>
          <div className="seg">
            <Link href={base({ m: "30d" })} className={key === "30d" ? "on" : ""}>30 DAYS</Link>
            {months.slice(0, 8).map((m) => (
              <Link key={m} href={base({ m })} className={key === m ? "on" : ""} data-tip={`${MONL[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`}>{MON[Number(m.slice(5, 7)) - 1].toUpperCase()}</Link>
            ))}
          </div>
          <div className="viewtog">
            <Link href={base({ view: "list" })} className={view === "list" ? "on" : ""} data-tip="List view" aria-label="List view"><I.list /></Link>
            <Link href={base({ view: "cal" })} className={view === "cal" ? "on" : ""} data-tip="Calendar view" aria-label="Calendar view"><I.cal /></Link>
          </div>
        </div>
        <div className="att-stats">
          <div><span>Present</span><b>{st.present}</b></div><div><span>WFH</span><b>{st.wfh}</b></div>
          <div><span>Leave</span><b>{st.leave}</b></div><div><span>Absent</span><b>{st.absent}</b></div>
          <div data-tip={`Days with first IN after ${t12(settings.shiftStart).replace(":00 ", " ")}${settings.graceMinutes ? ` + ${settings.graceMinutes} min grace` : ""}`}><span>Late arrivals</span><b>{st.late}{st.inN ? <small className="muted" style={{ fontWeight: 400, fontSize: 12 }}> / {st.inN}</small> : null}</b></div>
          <div data-tip="Average of Last OUT − First IN"><span>Avg gross hrs</span><b>{st.gN ? hmin(Math.round(st.gSum / st.gN)) : "—"}</b></div>
        </div>
        <AttLog rows={shown} view={view} calMonth={calMonth} today={today}
          ctx={{ employeeId: emp.id, who: emp.displayName, self, admin: v.isPeopleAdmin, canApply: !!lv.apply, shift, shiftLabel, rules }} />
      </div>
    </ApplyLeaveProvider>
  );
}
