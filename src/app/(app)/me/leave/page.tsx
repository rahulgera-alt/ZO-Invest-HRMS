import Link from "next/link";
import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { resolveTarget } from "@/lib/target";
import { monthlyConsumption } from "@/lib/leave";
import { remarkDeduction } from "@/lib/leave-rules";
import { addDays } from "@/lib/dates";
import { leaveView } from "@/lib/leave-view";
import { REQUEST_KIND_NAME } from "@/lib/att-constants";
import { fD, MONL, n2, plural } from "@/lib/fmt";
import { I } from "@/components/icons";
import { PreviewBar } from "@/components/time/me-header";
import { Donut, KekaCard, PolicyLink } from "@/components/time/leave-ui";
import { ApplyLeaveProvider, ApplyLeaveButton } from "@/components/time/apply-leave";
import { LeaveHistory, type HistRow } from "@/components/time/leave-history";
import { ReqMenu, WithdrawButton } from "@/components/time/req-actions";
import { PILL, StatusPill } from "@/components/time/status";

export const metadata = { title: "Leave" };

const day = (d: Date | null) => (d ? fD(d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })) : "—");

export default async function LeavePage({ searchParams }: { searchParams: Promise<{ emp?: string; tab?: string; apply?: string }> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const { emp, self } = await resolveTarget(v, sp.emp);
  const db = await getDb();
  const [lv, monthly, attReqs] = await Promise.all([
    leaveView(v, emp, { ledger: true }),
    monthlyConsumption(emp.id),
    db.select().from(t.attendanceRequests).where(eq(t.attendanceRequests.employeeId, emp.id)).orderBy(desc(t.attendanceRequests.createdAt)).limit(100),
  ]);
  const { today, history, kekas, canApply } = lv;
  const ids = [...new Set(history.flatMap(({ r }) => [r.createdById, r.decidedById, r.cancelledById]).concat(attReqs.map((a) => a.decidedById)).filter((x): x is number => !!x))];
  const names = new Map((ids.length ? await db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(inArray(t.employees.id, ids)) : []).map((x) => [x.id, x.name]));

  const pend = history.filter(({ r }) => r.status === "pending").reverse();
  const past = [...history].filter(({ r }) => r.status !== "pending").sort((a, b) => b.r.fromDate.localeCompare(a.r.fromDate));
  const tab = sp.tab === "att" ? "att" : sp.tab === "history" || !pend.length ? "history" : "pending";
  const q = (k: string) => `/me/leave?${self ? "" : `emp=${emp.id}&`}tab=${k}`;
  const el = lv.balances.find((b) => b.type.accrual === "monthly_upfront");
  const elKeka = kekas.find((k) => k.accrual === "monthly_upfront");

  // My Leave Stats: this year's taken leave by weekday and by leave type
  const year = today.slice(0, 4);
  const taken = history.filter(({ r }) => (r.status === "recorded" || r.status === "approved"));
  const DOWS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const weekly = DOWS.map(() => 0);
  const byType = new Map<string, number>();
  for (const { r, type } of taken) for (const d of r.dates) {
    if (d.portion <= 0 || !d.date.startsWith(year)) continue;
    weekly[(new Date(`${d.date}T00:00:00Z`).getUTCDay() + 6) % 7] += d.portion;
    byType.set(type, (byType.get(type) ?? 0) + d.portion);
  }
  // Absent days (and leave marked straight on attendance) are deducted from Earned Leave too — same as Monthly Stats.
  const covered = new Set(taken.flatMap(({ r }) => r.dates.map((d) => d.date)));
  const attDays = await db.select({ date: t.attendanceDays.date, remark: t.attendanceDays.remark }).from(t.attendanceDays)
    .where(and(eq(t.attendanceDays.employeeId, emp.id), gte(t.attendanceDays.date, `${year}-01-01`), lte(t.attendanceDays.date, `${year}-12-31`)));
  for (const a of attDays) {
    const w = covered.has(a.date) ? 0 : remarkDeduction(a.remark);
    if (!w) continue;
    weekly[(new Date(`${a.date}T00:00:00Z`).getUTCDay() + 6) % 7] += w;
    const k = /absent/i.test(a.remark ?? "") ? "Absent" : el?.type.name ?? "Earned Leave";
    byType.set(k, (byType.get(k) ?? 0) + w);
  }

  // Leave History (Keka): HRMS/Sheet requests + leave/absent days marked straight on the monthly attendance sheets.
  const elName = el?.type.name ?? "Earned Leave";
  const sheetDays = (await db.select({ date: t.attendanceDays.date, remark: t.attendanceDays.remark }).from(t.attendanceDays)
    .where(eq(t.attendanceDays.employeeId, emp.id)))
    .filter((a) => !covered.has(a.date) && remarkDeduction(a.remark) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const runs: { from: string; to: string; remark: string; days: number }[] = [];
  for (const a of sheetDays) {
    const last = runs.at(-1), w = remarkDeduction(a.remark), rk = a.remark ?? "";
    if (last && last.remark === rk && w === 1 && addDays(last.to, 1) === a.date) { last.to = a.date; last.days += 1; }
    else runs.push({ from: a.date, to: a.date, remark: rk, days: w });
  }
  const rangeOf = (f: string, to: string) => (f === to ? fD(f) : `${fD(f)} – ${fD(to)}`);
  const histRows: HistRow[] = [
    ...past.map(({ r, type }): HistRow => {
      const range = rangeOf(r.fromDate, r.toDate);
      const half = r.dates.find((d) => d.portion === 0.5);
      const by = r.status === "cancelled" ? names.get(r.cancelledById ?? 0) : r.decidedById ? names.get(r.decidedById) : null;
      return {
        key: `r${r.id}`, from: r.fromDate, range, days: `${plural(Number(r.days), "Day")}${half ? ` · ${half.half}` : ""}`,
        type, sub: `${r.status === "recorded" ? "Applied" : "Requested"} on ${day(r.createdAt)}${r.legacyId ? " · from Sheet" : ""}`,
        status: PILL[r.status] ?? r.status, pill: PILL[r.status] ?? r.status,
        statusBy: by ? `by ${by}` : r.status === "recorded" ? "applied in HRMS" : null,
        requestedBy: names.get(r.createdById ?? 0) ?? emp.displayName,
        actionOn: r.status === "cancelled" ? day(r.cancelledAt) : r.decidedAt ? day(r.decidedAt) : "—",
        note: r.note ?? "", reason: r.status === "cancelled" ? r.cancelNote ?? "" : r.decisionNote ?? "",
        cancel: canApply && (r.status === "recorded" || r.status === "approved") ? { leaveId: r.id, label: `${type} · ${range} (${plural(Number(r.days), "day")})` } : undefined,
      };
    }),
    ...runs.map((x): HistRow => ({
      key: `a${x.from}`, from: x.from, range: rangeOf(x.from, x.to), days: plural(x.days, "Day"),
      type: /absent/i.test(x.remark) ? `Absent (deducted from ${elName})` : elName, sub: "Marked on the attendance sheet",
      status: "Recorded", pill: "Recorded", statusBy: "from attendance", requestedBy: "Attendance sheet", actionOn: "—",
      note: x.remark, reason: "",
    })),
  ].sort((a, b) => b.from.localeCompare(a.from));

  return (
    <ApplyLeaveProvider p={lv.apply} key={sp.apply ?? "none"} autoOpen={!!sp.apply}>
      <PreviewBar name={emp.displayName} self={self} admin={v.isPeopleAdmin} tab="leave" />
      <div className="bal-grid">
        {kekas.map((k) => <KekaCard key={k.code} d={k} />)}
        <div className="card req-card">
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Leave actions</h3>
          {canApply ? <div><ApplyLeaveButton id="reqBtn" /></div> : <div className="muted small">Only {emp.displayName.split(" ")[0]} or HR can request leave here.</div>}
          <PolicyLink items={lv.balances.filter((b) => b.type.policy).map((b) => ({ name: b.type.name, policy: b.type.policy!, earned: b.type.accrual === "monthly_upfront" }))} />
          {elKeka && (elKeka.available ?? 0) <= 0 ? <div className="nobal">No {elKeka.title} balance — new {elKeka.title} requests are blocked.</div> : null}
          {el?.pending ? <div className="hint">⏳ {n2(el.pending)} days of {el.type.name} are pending approval.</div> : null}
        </div>
      </div>

      <div className="sec-title">My Leave Stats</div>
      <div className="ls">
        <WeeklyPattern w={weekly} labels={DOWS} year={year} />
        <TypesDonut items={[...byType.entries()].map(([name, days]) => ({ name, days }))} year={year} />
        <MonthlyChart m={monthly} curKey={today.slice(0, 7)} year={year} />
      </div>

      <div className="sec-title">Leave History</div>
      <div className="card" id="reqCard">
        <div className="tabsline">
          {pend.length ? <Link href={q("pending")} className={tab === "pending" ? "on" : ""}>Pending ({pend.length})</Link> : null}
          <Link href={q("history")} className={tab === "history" ? "on" : ""}>History ({histRows.length})</Link>
          <Link href={q("att")} className={tab === "att" ? "on" : ""}>Attendance requests ({attReqs.length})</Link>
        </div>

        {tab === "pending" ? (
          <div>{pend.map(({ r, type }) => {
            const range = r.fromDate === r.toDate ? fD(r.fromDate) : `${fD(r.fromDate)} – ${fD(r.toDate)}`;
            const created = r.createdAt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            return (
              <div key={r.id} className="req"><div className="ic"><I.plane /></div>
                <div><div className="lab">{r.toDate < today ? "Past leave" : "Upcoming leave"}</div><div className="val">{range} <span className="muted">({plural(Number(r.days), "day")})</span></div></div>
                <div><div className="lab">Leave type</div><div className="val">{type}</div></div>
                <div><div className="lab">Requested on</div><div className="val">{fD(created)}</div></div>
                <div><div className="lab">Status</div><div className="val"><StatusPill status={r.status} /></div></div>
                <div style={{ position: "relative" }}>{canApply ? <ReqMenu leaveId={r.id} label={`${type} · ${range} (${plural(Number(r.days), "day")})`} /> : null}</div>
                {r.note ? <div className="note"><b>Leave Note:</b>{r.note}</div> : null}
              </div>
            );
          })}</div>
        ) : tab === "history" ? (
          !histRows.length ? <div className="empty"><I.inboxEmpty />No past leave requests yet.</div> : (
            <>
              {el ? (
                <div className="hsum">
                  <span>Leave days<b>{n2(el.breakdown.leaveDays)}</b></span>
                  <span>From attendance sheet<b>{n2(el.breakdown.absenceDays)}</b></span>
                  <span>Total deducted from {el.type.name}<b>{n2(el.consumed)}</b></span>
                </div>
              ) : null}
              <LeaveHistory rows={histRows} />
            </>
          )
        ) : (
          !attReqs.length ? <div className="empty"><I.inboxEmpty />No regularization, WFH, on duty, partial day or comp off requests yet.</div> : (
            <div className="htable"><table className="grid">
              <thead><tr><th>Dates</th><th>Request</th><th>Status</th><th>Reason</th><th>Action taken on</th><th /></tr></thead>
              <tbody>
                {attReqs.map((a) => {
                  const p = a.payload;
                  const detail = a.kind === "regularize" ? `${String(p.firstIn ?? "").slice(0, 5)} – ${String(p.lastOut ?? "").slice(0, 5)}`
                    : a.kind === "partial_day" ? `${p.minutes} min · ${String(p.when ?? "").replace("_", " ")}`
                    : a.kind === "comp_off" ? `${p.portion} day` : p.days ? plural(Number(p.days), "working day") : "";
                  return (
                    <tr key={a.id}>
                      <td>{a.fromDate === a.toDate ? fD(a.fromDate) : `${fD(a.fromDate)} – ${fD(a.toDate)}`}<small>Requested on {day(a.createdAt)}</small></td>
                      <td>{REQUEST_KIND_NAME[a.kind]}{detail ? <small>{detail}</small> : null}</td>
                      <td><StatusPill status={a.status} />{a.decidedById ? <small>by {names.get(a.decidedById)}</small> : null}</td>
                      <td className="note">{a.reason}{a.decisionNote ? <small>Approver: {a.decisionNote}</small> : null}</td>
                      <td>{a.decidedAt ? day(a.decidedAt) : "—"}</td>
                      <td style={{ width: 80, textAlign: "right" }}>{self && a.status === "pending" ? <WithdrawButton id={a.id} /> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )
        )}
      </div>
    </ApplyLeaveProvider>
  );
}

/** Keka "Weekly Pattern": leave days this year by day of the week. */
function WeeklyPattern({ w, labels, year }: { w: number[]; labels: string[]; year: string }) {
  const max = Math.max(...w, 0);
  return (
    <div className="card ls-card">
      <div className="card-h"><h3>Weekly Pattern</h3>
        <span className="info" data-tip={`Your leave in ${year}, split by day of the week, so you can see which days you were mostly on leave. Absent days count as well, and weekly offs inside a leave (sandwich rule) count too.`}>i</span></div>
      <div className="wp">
        {w.map((v, i) => (
          <div key={labels[i]} className="wp-c" data-tip={`${labels[i]}: ${n2(v)} day${v === 1 ? "" : "s"}`}>
            <div className="wp-b"><i style={{ height: max ? `${Math.max(4, (v / max) * 100)}%` : "4%", opacity: v ? 1 : 0.35 }} /></div>
            <span>{labels[i]}</span>
          </div>
        ))}
      </div>
      {!max ? <div className="ls-empty">No leave taken in {year} yet.</div> : null}
    </div>
  );
}

const TYPE_COLORS = ["#e98585", "#f2c94c", "#c2b89c", "#5bc0d0", "#9bbf3b", "#8f85d6", "#f2994a"];
/** Keka "Consumed Leave Types": share of this year's leave days per type. */
function TypesDonut({ items, year }: { items: { name: string; days: number }[]; year: string }) {
  const total = items.reduce((a, x) => a + x.days, 0);
  return (
    <div className="card ls-card">
      <div className="card-h"><h3>Consumed Leave Types</h3>
        <span className="info" data-tip={`Leave days taken in ${year}, by leave type. Absent days are deducted from Earned Leave.${items.length ? " " + items.map((x) => `${x.name}: ${n2(x.days)}`).join(" · ") : ""}`}>i</span></div>
      <div className="ld">
        <div className="donut-wrap ld-d">
          <Donut size={108} stroke={14} segs={items.length ? items.map((x, i) => ({ v: x.days, c: TYPE_COLORS[i % TYPE_COLORS.length], t: `${x.name}: ${n2(x.days)} day${x.days === 1 ? "" : "s"}` })) : []} />
          <div className="donut-c ld-c">Leave<br />Types</div>
        </div>
        <div className="ld-l">
          {items.length ? items.map((x, i) => <div key={x.name}><i style={{ background: TYPE_COLORS[i % TYPE_COLORS.length] }} />{x.name}<b>{n2(x.days)}</b></div>)
            : <div className="muted">No leave taken in {year} yet.</div>}
          {items.length > 1 ? <div className="ld-t">Total<b>{n2(total)}</b></div> : null}
        </div>
      </div>
    </div>
  );
}

/** Apps Script monthlyChart(): stacked bars per month, Earned/absent + other leave. */
function MonthlyChart({ m, curKey, year }: { m: { label: string; key: string; earned: number; other: number }[]; curKey: string; year: string }) {
  const W = 640, H = 150, padL = 24, padB = 24, padT = 14;
  const max = Math.max(2, ...m.map((x) => x.earned + x.other));
  const step = Math.ceil(max / 4), top = step * 4;
  const cw = (W - padL) / 12, bw = Math.min(46, cw * 0.55);
  const y = (v: number) => H - padB - (v / top) * (H - padB - padT);
  return (
    <div className="card">
      <div className="card-h"><h3>Monthly Stats</h3>
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <div className="legend"><span><i style={{ background: "#8f85d6" }} />Earned / absent</span><span><i style={{ background: "#4fc3c9" }} />Other leave</span></div>
          <span className="info" data-tip={`Leave days deducted each month in ${year} (Absent/Leave = 1, half day = 0.5), plus other leave types such as Bereavement, Comp off or Unpaid.`}>i</span>
        </div>
      </div>
      <div className="chart"><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        {Array.from({ length: 5 }, (_, i) => (
          <g key={i}><line x1={padL} x2={W} y1={y(i * step)} y2={y(i * step)} stroke="var(--line)" strokeDasharray={i ? "3 4" : undefined} />
            <text x={padL - 8} y={y(i * step) + 4} textAnchor="end" fontSize="10" fill="var(--faint)">{i * step}</text></g>
        ))}
        {m.map((x, i) => {
          const cx = padL + cw * i + cw / 2, yEl = y(x.earned), yBl = y(x.earned + x.other);
          const cur = x.key === curKey;
          return (
            <g key={x.key} className="bar"><title>{`${MONL[i]}: ${n2(x.earned)} Earned/absent${x.other ? `, ${n2(x.other)} other leave` : ""}`}</title>
              <rect x={cx - cw / 2} y={padT} width={cw} height={H - padB - padT} fill="transparent" />
              {x.earned ? <rect x={cx - bw / 2} y={yEl} width={bw} height={H - padB - yEl} fill="#8f85d6" rx="2" /> : <rect x={cx - bw / 2} y={H - padB - 2} width={bw} height="2" fill="#c7c1ee" />}
              {x.other ? <rect x={cx - bw / 2} y={yBl} width={bw} height={yEl - yBl} fill="#4fc3c9" rx="2" /> : null}
              {x.earned + x.other ? <text x={cx} y={yBl - 5} textAnchor="middle" fontSize="10.5" fill="var(--muted)">{n2(x.earned + x.other)}</text> : null}
              <text x={cx} y={H - 8} textAnchor="middle" fontSize="11.5" fill={cur ? "var(--pri)" : "var(--muted)"} fontWeight={cur ? 600 : 400}>{x.label}</text>
            </g>
          );
        })}
      </svg></div>
    </div>
  );
}
