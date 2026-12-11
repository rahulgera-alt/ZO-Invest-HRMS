import Link from "next/link";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { todayIST } from "@/lib/dates";
import { MON, MONL, hmin, n2, pad } from "@/lib/fmt";
import { WORKED, arrivals, attendancePeriod, daysBetween, daysFor, filterOptions, leaveInRange, people, range, todayBuckets, totalBalance, type Filters } from "@/lib/time-dash";
import { DashFilters, DashHead, Ico, KpiCard, StackedBars, StatTile, pctChange } from "@/components/time/dash-ui";
import { addDays } from "@/lib/dates";

export const metadata = { title: "Time Attend · Dashboard" };

type SP = { tab?: string; from?: string; to?: string; dept?: string; loc?: string; unit?: string };
const TABS = [
  { key: "attendance", label: "Attendance Summary" },
  { key: "attendance-analytics", label: "Attendance Analytics" },
  { key: "leave", label: "Leave Summary" },
  { key: "leave-analytics", label: "Leave Analytics" },
];
const short = (d: string) => `${d.slice(8, 10)} ${MON[Number(d.slice(5, 7)) - 1]}`;
const hm = (m: number) => `${Math.floor(m / 60)}h ${Math.round(m % 60)}m`;

export default async function TimeDashboard({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const tab = TABS.some((x) => x.key === sp.tab) ? sp.tab! : "attendance";
  const f: Filters = { dept: Number(sp.dept) || undefined, loc: Number(sp.loc) || undefined };
  const unit = sp.unit === "pct" ? "pct" : "count";
  const { from, to } = range(sp.from, sp.to);
  const [opts, ps] = await Promise.all([filterOptions(), people(f)]);
  const href = (patch: Partial<SP>) => {
    const q = new URLSearchParams();
    const all = { ...sp, ...patch };
    for (const [k, v] of Object.entries(all)) if (v) q.set(k, String(v));
    return `/time/dashboard?${q.toString()}`;
  };

  return (
    <div className="ta">
      <div className="ta-sub">
        {TABS.map((x) => <Link key={x.key} href={href({ tab: x.key, unit: undefined })} className={x.key === tab ? "on" : ""}>{x.label}</Link>)}
      </div>
      {tab === "attendance" ? await AttendanceSummary({ ps, opts, from, to, unit, href })
        : tab === "leave" ? await LeaveSummary({ ps, opts, from, to, unit, href })
        : tab === "attendance-analytics" ? await AttendanceAnalytics({ ps, opts, from, to })
        : await LeaveAnalytics({ ps, opts, from, to })}
    </div>
  );
}

type Ctx = { ps: Awaited<ReturnType<typeof people>>; opts: Awaited<ReturnType<typeof filterOptions>>; from: string; to: string };

async function AttendanceSummary({ ps, opts, from, to, unit, href }: Ctx & { unit: "count" | "pct"; href: (p: Partial<SP>) => string }) {
  const today = todayIST();
  const [todayDays, period] = await Promise.all([daysFor(ps, today, today), attendancePeriod(ps, from, to)]);
  const b = todayBuckets(ps, todayDays, today);
  const { now, before } = period;
  const dates = daysBetween(from, to);
  const arr = arrivals(ps, period.days, dates);
  const series = [
    { name: "On time", color: "#e8734a" }, { name: "Late", color: "#c879c2" }, { name: "WFH / On duty", color: "#f5c04a" },
    { name: "On leave", color: "#8f85d6" }, { name: "Absent", color: "#f08c8c" }, { name: "Holiday / Weekly off", color: "#5ec2cc" },
  ];
  return (
    <>
      <DashHead title="Today’s attendance stats"><DashFilters depts={opts.depts} locs={opts.locs} /></DashHead>
      <div className="ta-tiles">
        <StatTile label="Total Employees" value={ps.length} color="#7b5fc7" />
        <StatTile label="Early/On Time Arrivals" value={b.onTime.length} color="#b5b200" names={b.onTime} />
        <StatTile label="Late Arrivals" value={b.late.length} color="#3d8fd6" names={b.late} />
        <StatTile label="Not In Yet" value={b.notIn.length} color="#e05a5a" names={b.notIn} />
        <StatTile label="Work From Home" value={b.wfh.length} color="#f0b429" names={b.wfh} />
        <StatTile label="On Duty" value={b.onDuty.length} color="#c64fa8" names={b.onDuty} />
        <StatTile label="Remote Clock-In" value={b.remote.length} color="#3d8fd6" names={b.remote} />
        <StatTile label="Holiday/Weekly Off" value={b.off.length} color="#8a8a8a" names={b.off} />
      </div>

      <DashHead title="Attendance for past dates"><DashFilters from={from} to={to} showRange /></DashHead>
      <div className="ta-kpis">
        <KpiCard active value={`${now.presentPct.toFixed(2)}%`} title="Employees Present" sub="%age of working days employees were present (office, WFH or on duty) during the selected duration." change={pctChange(now.presentPct, before.presentPct)} icon={Ico.user} />
        <KpiCard value={`${hm(now.avgWorkMin)}/day`} title="Avg. Work Hours Spent" sub="Avg. effective hours spent by employees during the selected duration." change={pctChange(now.avgWorkMin, before.avgWorkMin)} icon={Ico.clock} />
        <KpiCard value={`${hm(now.avgOtMin)}/day`} title="Avg. Overtime Hours" sub={`Avg. time worked beyond the ${hm(period.shift)} shift during the selected duration.`} change={pctChange(now.avgOtMin, before.avgOtMin)} icon={Ico.clock} />
        <KpiCard value={String(now.discrepancies)} title="Total Attendance Discrepancies" sub="Days with a missing IN or OUT punch during the selected period." change={pctChange(now.discrepancies, before.discrepancies)} goodWhenUp={false} icon={Ico.warn} />
      </div>
      <StackedBars title="Employees arrival stats" yLabel={unit === "pct" ? "Employees (%)" : "Employees (count)"} total={ps.length} unit={unit}
        toggleHref={(u) => href({ unit: u === "pct" ? "pct" : undefined })} series={series}
        rows={arr.map((a) => ({ label: short(a.date), parts: [a.onTime, a.late, a.wfh, a.leave, a.absent, a.off],
          tip: `${short(a.date)}: ${a.onTime} on time, ${a.late} late, ${a.wfh} WFH/on duty, ${a.leave} on leave, ${a.absent} absent, ${a.off} off` }))} />
    </>
  );
}

async function LeaveSummary({ ps, opts, from, to, unit, href }: Ctx & { unit: "count" | "pct"; href: (p: Partial<SP>) => string }) {
  const today = todayIST();
  const n = daysBetween(from, to).length;
  const [todayDays, curDays, prevDays, balance] = await Promise.all([
    daysFor(ps, today, today), daysFor(ps, from, to), daysFor(ps, addDays(from, -n), addDays(from, -1)), totalBalance(ps),
  ]);
  const [lt, cur, prev] = await Promise.all([
    leaveInRange(ps, today, today, todayDays), leaveInRange(ps, from, to, curDays), leaveInRange(ps, addDays(from, -n), addDays(from, -1), prevDays),
  ]);
  const typeOf = new Map(lt.types.map((x) => [x.id, x]));
  const nameOf = new Map(ps.map((p) => [p.id, p.name]));
  const who = (pred: (typeId: number) => boolean) => [...new Set(lt.entries.filter((e) => pred(e.typeId)).map((e) => nameOf.get(e.emp)!))];
  const isSick = (id: number) => /sick/i.test(typeOf.get(id)?.name ?? "") || typeOf.get(id)?.code === "SL";
  const paid = who((id) => !!typeOf.get(id)?.paid && !isSick(id));
  const unpaid = who((id) => !typeOf.get(id)?.paid);
  const sick = who(isSick);
  const awol = ps.filter((p) => todayDays.get(p.id)?.[0]?.kind === "absent").map((p) => p.name);

  const pctOn = (x: typeof cur) => (ps.length ? (new Set(x.entries.map((e) => e.emp)).size / ps.length) * 100 : 0);
  const avg = (x: typeof cur) => (ps.length ? x.entries.reduce((s, e) => s + e.portion, 0) / ps.length : 0);
  const back = (x: typeof cur) => x.entries.filter((e) => e.backdated).reduce((s, e) => s + e.portion, 0);
  const perDay = daysBetween(from, to).map((d) => ({ d, n: new Set(cur.entries.filter((e) => e.date === d).map((e) => e.emp)).size }));

  return (
    <>
      <DashHead title="Today’s leave stats"><DashFilters depts={opts.depts} locs={opts.locs} /></DashHead>
      <div className="ta-tiles four">
        <StatTile label="Paid Leave" value={paid.length} color="#4fc3c9" names={paid} />
        <StatTile label="Unpaid Leave" value={unpaid.length} color="#f0b429" names={unpaid} />
        <StatTile label="Sick Leave" value={sick.length} color="#3d8fd6" names={sick} />
        <StatTile label="AWOL (Absent Without Leave)" value={awol.length} color="#e05a5a" names={awol} />
      </div>

      <DashHead title="Leave for past dates"><DashFilters from={from} to={to} showRange /></DashHead>
      <div className="ta-kpis">
        <KpiCard active value={`${pctOn(cur).toFixed(2)}%`} title="Employees on Leave" sub="%age of employees that were on leave during the selected duration." change={pctChange(pctOn(cur), pctOn(prev))} goodWhenUp={false} icon={Ico.user} />
        <KpiCard value={`${n2(avg(cur))} Days`} title="Avg. Leave Taken" sub="Avg. leave taken by an employee during the selected duration." change={pctChange(avg(cur), avg(prev))} goodWhenUp={false} icon={Ico.clock} />
        <KpiCard value={`${n2(balance)} Days`} title="Total Leave Balance" sub="Balance available with employees irrespective of selected date range (unlimited types excluded)." change={null} icon={Ico.clock} />
        <KpiCard value={`${n2(back(cur))} Days`} title="Backdated Leave Taken" sub="Total leave applied for after the leave had been consumed/taken." change={pctChange(back(cur), back(prev))} goodWhenUp={false} icon={Ico.user} />
      </div>
      <StackedBars title="Employees’ leave stats" yLabel={unit === "pct" ? "Employees on leave (%)" : "Employees on leave (count)"} total={ps.length} unit={unit}
        toggleHref={(u) => href({ unit: u === "pct" ? "pct" : undefined })} series={[{ name: "On leave", color: "#ec8484" }]}
        rows={perDay.map((x) => ({ label: short(x.d), parts: [x.n], tip: `${short(x.d)}: ${x.n} on leave` }))} />
    </>
  );
}

async function AttendanceAnalytics({ ps, opts, from, to }: Ctx) {
  const today = todayIST();
  const yStart = `${today.slice(0, 4)}-01-01`;
  const [yearDays, rangeDays] = await Promise.all([daysFor(ps, yStart, today), daysFor(ps, from, to)]);
  const months = Array.from({ length: Number(today.slice(5, 7)) }, (_, i) => `${today.slice(0, 4)}-${pad(i + 1)}`);
  const monthly = months.map((m) => {
    const c = { present: 0, wfh: 0, leave: 0, absent: 0 };
    for (const rows of yearDays.values()) for (const r of rows) if (r.date.startsWith(m)) {
      if (r.kind === "present") c.present++; else if (r.kind === "wfh" || r.kind === "on_duty") c.wfh++;
      else if (r.kind === "leave") c.leave++; else if (r.kind === "absent") c.absent++;
    }
    return { m, ...c };
  });
  const rows = ps.map((p) => {
    const ds = rangeDays.get(p.id) ?? [];
    const work = ds.filter((r) => !["holiday", "woff", "none"].includes(r.kind) && !(r.isToday && r.kind === "today"));
    const worked = work.filter((r) => WORKED.has(r.kind)).length;
    const ins = ds.filter((r) => r.firstIn).map((r) => r.firstIn!);
    const avgIn = ins.length ? Math.round(ins.reduce((s, x) => s + Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)), 0) / ins.length) : null;
    const hrs = ds.map((r) => r.effMin ?? r.grossMin).filter((x): x is number => !!x);
    return {
      p, work: work.length, present: ds.filter((r) => r.kind === "present").length, wfh: ds.filter((r) => r.kind === "wfh" || r.kind === "on_duty").length,
      leave: ds.filter((r) => r.kind === "leave").length, absent: ds.filter((r) => r.kind === "absent").length,
      late: ds.filter((r) => r.lateMin && r.lateMin > 0).length, avgIn, avgHrs: hrs.length ? hrs.reduce((s, x) => s + x, 0) / hrs.length : null,
      missing: ds.filter((r) => r.incomplete && !r.isToday).length, pct: work.length ? (worked / work.length) * 100 : null,
    };
  });
  return (
    <>
      <DashHead title={`Attendance trend · ${today.slice(0, 4)}`}><DashFilters depts={opts.depts} locs={opts.locs} /></DashHead>
      <StackedBars title="Person-days by status, month by month" yLabel="Person-days" total={ps.length} unit="count"
        series={[{ name: "Present", color: "#56c0cc" }, { name: "WFH / On duty", color: "#f5c04a" }, { name: "Leave", color: "#8f85d6" }, { name: "Absent", color: "#f08c8c" }]}
        rows={monthly.map((x) => ({ label: MON[Number(x.m.slice(5)) - 1], parts: [x.present, x.wfh, x.leave, x.absent],
          tip: `${MONL[Number(x.m.slice(5)) - 1]}: ${x.present} present, ${x.wfh} WFH/on duty, ${x.leave} leave, ${x.absent} absent` }))} />
      <DashHead title="Employee-wise attendance"><DashFilters from={from} to={to} showRange /></DashHead>
      <section className="card"><div className="scroll-x">
        <table className="grid ta-table">
          <thead><tr><th>Employee</th><th>Department</th><th>Working days</th><th>Present</th><th>WFH / OD</th><th>Leave</th><th>Absent</th><th>Late</th><th>Avg. in time</th><th>Avg. work hrs</th><th>Missing punch</th><th>Attendance %</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.p.id}>
              <td><Link href={`/me/attendance?emp=${r.p.id}`}>{r.p.name}</Link><small>{r.p.code}</small></td><td>{r.p.dept}</td>
              <td>{r.work}</td><td>{r.present}</td><td>{r.wfh}</td><td>{r.leave}</td><td>{r.absent}</td>
              <td>{r.late ? <span className="pill warn">{r.late}</span> : 0}</td>
              <td>{r.avgIn === null ? "—" : `${pad(Math.floor(r.avgIn / 60))}:${pad(r.avgIn % 60)}`}</td>
              <td>{r.avgHrs === null ? "—" : hmin(Math.round(r.avgHrs))}</td>
              <td>{r.missing ? <span className="pill bad">{r.missing}</span> : 0}</td>
              <td>{r.pct === null ? "—" : <b>{r.pct.toFixed(1)}%</b>}</td>
            </tr>
          ))}</tbody>
        </table>
        {!rows.length ? <div className="empty">No employees match these filters.</div> : null}
      </div></section>
    </>
  );
}

async function LeaveAnalytics({ ps, opts, from, to }: Ctx) {
  const today = todayIST();
  const yStart = `${today.slice(0, 4)}-01-01`;
  const [yearDays, rangeDays] = await Promise.all([daysFor(ps, yStart, today), daysFor(ps, from, to)]);
  const [year, cur] = await Promise.all([leaveInRange(ps, yStart, today, yearDays), leaveInRange(ps, from, to, rangeDays)]);
  const COLORS = ["#8f85d6", "#4fc3c9", "#f5c04a", "#ec8484", "#5f9fd8", "#c879c2"];
  const used = year.types.filter((x) => year.entries.some((e) => e.typeId === x.id));
  const types = used.length ? used : year.types.filter((x) => x.active).slice(0, 3);
  const months = Array.from({ length: Number(today.slice(5, 7)) }, (_, i) => `${today.slice(0, 4)}-${pad(i + 1)}`);
  const sum = (es: typeof cur.entries) => es.reduce((s, e) => s + e.portion, 0);
  const rangeTypes = cur.types.filter((x) => cur.entries.some((e) => e.typeId === x.id));
  return (
    <>
      <DashHead title={`Leave trend · ${today.slice(0, 4)}`}><DashFilters depts={opts.depts} locs={opts.locs} /></DashHead>
      <StackedBars title="Leave days taken, month by month" yLabel="Leave days" total={ps.length} unit="count"
        series={types.map((x, i) => ({ name: x.name, color: COLORS[i % COLORS.length] }))}
        rows={months.map((m) => {
          const parts = types.map((x) => sum(year.entries.filter((e) => e.typeId === x.id && e.date.startsWith(m))));
          return { label: MON[Number(m.slice(5)) - 1], parts, tip: `${MONL[Number(m.slice(5)) - 1]}: ${types.map((x, i) => `${n2(parts[i])} ${x.name}`).join(", ")}` };
        })} />
      <DashHead title="Employee-wise leave"><DashFilters from={from} to={to} showRange /></DashHead>
      <section className="card"><div className="scroll-x">
        <table className="grid ta-table">
          <thead><tr><th>Employee</th><th>Department</th>{rangeTypes.map((x) => <th key={x.id}>{x.name}</th>)}<th>Total days</th><th>Backdated</th></tr></thead>
          <tbody>{ps.map((p) => {
            const mine = cur.entries.filter((e) => e.emp === p.id);
            return (
              <tr key={p.id}>
                <td><Link href={`/me/leave?emp=${p.id}`}>{p.name}</Link><small>{p.code}</small></td><td>{p.dept}</td>
                {rangeTypes.map((x) => <td key={x.id}>{n2(sum(mine.filter((e) => e.typeId === x.id)))}</td>)}
                <td><b>{n2(sum(mine))}</b></td><td>{n2(sum(mine.filter((e) => e.backdated)))}</td>
              </tr>
            );
          })}</tbody>
        </table>
        {!rangeTypes.length ? <div className="empty">No leave taken between these dates.</div> : null}
      </div></section>
    </>
  );
}
