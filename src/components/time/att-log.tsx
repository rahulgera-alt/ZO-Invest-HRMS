"use client";
import { useState } from "react";
import { fDshort, hmin, hms, MON, pad, t12 } from "@/lib/fmt";
import type { RequestRules } from "@/lib/policy-config";
import { I } from "@/components/icons";
import { DayMenu, type MenuDay } from "./day-menu";

export type AttRow = {
  date: string; dow: string; kind: string; remark: string; note: string; firstIn: string | null; lastOut: string | null;
  punches: [string, "IN" | "OUT", string][]; holiday: string; isToday: boolean; isOff: boolean; isFuture: boolean;
  grossMin: number | null; effMin: number | null; breakMin: number | null; lateMin: number | null; segments: [number, number][];
  incomplete: boolean; locked: boolean;
  leave: { id: number; type: string; code: string; status: string; portion: number; half: string } | null;
  pending: { id: number; label: string }[];
};

type Ctx = { employeeId: number; who: string; self: boolean; admin: boolean; canApply: boolean; shift: [number, number]; shiftLabel: string; rules: RequestRules };

/* ---- 8 AM → 10 PM timeline, 330px, teal segments, shift markers (Apps Script timeline) ---- */
function Timeline({ r, shift }: { r: AttRow; shift: [number, number] }) {
  const S0 = 8 * 60, S1 = 22 * 60, W = 330;
  const px = (m: number) => Math.max(0, Math.min(W, ((m - S0) / (S1 - S0)) * W));
  return (
    <div className="tl" data-tip={`8 AM → 10 PM · markers show ${t12(`${pad(Math.floor(shift[0] / 60))}:${pad(shift[0] % 60)}`).replace(":00 ", " ")} – ${t12(`${pad(Math.floor(shift[1] / 60))}:${pad(shift[1] % 60)}`).replace(":00 ", " ")} shift`}>
      <div className="ticks">{Array.from({ length: 15 }, (_, i) => <i key={i} />)}</div>
      {r.segments.map(([a, b], i) => <div key={i} className="seg-b" style={{ left: px(a), width: Math.max(2, px(b) - px(a)) }} />)}
      <div className="shift" style={{ left: px(shift[0]) }} /><div className="shift" style={{ left: px(shift[1]) }} />
    </div>
  );
}
function EffRing({ min }: { min: number | null }) {
  const p = Math.max(0, Math.min(1, (min || 0) / 480)), r = 7, c = 2 * Math.PI * r;
  if (p >= 1) return <svg width="18" height="18"><circle cx="9" cy="9" r="8" fill="#4fc3c9" /></svg>;
  return (
    <svg width="18" height="18"><circle cx="9" cy="9" r={r} fill="none" stroke="#4fc3c9" strokeWidth="1.6" opacity=".35" />
      <circle cx="9" cy="9" r={r} fill="none" stroke="#4fc3c9" strokeWidth="3.2" strokeDasharray={`${p * c} ${c}`} transform="rotate(-90 9 9)" /></svg>
  );
}

const menuDay = (r: AttRow): MenuDay => ({
  date: r.date, dow: r.dow, firstIn: r.firstIn, lastOut: r.lastOut, remark: r.remark, note: r.note, isOff: r.isOff, isFuture: r.isFuture,
  canLeave: !["woff", "holiday", "leave"].includes(r.kind) && r.leave?.status !== "pending" && !(r.leave && r.leave.portion >= 1),
  leave: r.leave ? { id: r.leave.id, type: r.leave.type, status: r.leave.status } : null, pending: r.pending,
});

/* ---- punch popover (Apps Script showPop) ---- */
function Pop({ r, at, shiftLabel }: { r: AttRow; at: DOMRect; shiftLabel: string }) {
  const pairs: { in?: string; out?: string }[] = [];
  let cur: { in?: string; out?: string } | null = null;
  for (const [time, io] of [...r.punches].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (io === "IN") { if (cur) pairs.push(cur); cur = { in: time }; }
    else if (cur && !cur.out) { cur.out = time; pairs.push(cur); cur = null; } else pairs.push({ out: time });
  }
  if (cur) pairs.push(cur);
  const KIND: Record<string, string> = { woff: "Weekly off", holiday: `Holiday · ${r.holiday}`, leave: "On leave", wfh: "Work from home", on_duty: "On duty", absent: "Absent", none: "No time entries logged", today: "No time entries logged yet" };
  const left = Math.max(10, at.right - 250);
  const top = at.bottom + 8 + 220 > innerHeight - 10 ? Math.max(10, at.top - 228) : at.bottom + 8;
  return (
    <div className="pop show" style={{ left, top }}>
      <h5>General Shift ({r.date.slice(8)} {MON[Number(r.date.slice(5, 7)) - 1]})</h5><div className="muted">{shiftLabel}</div>
      {pairs.length ? (
        <><hr /><b style={{ fontSize: 12 }}>PUNCH LOG</b>
          <div className="pl">{pairs.map((q, i) => (
            <PairCells key={i} q={q} />
          ))}</div></>
      ) : r.firstIn || r.lastOut ? (
        <><hr /><div className="pl"><PairCells q={{ in: r.firstIn ?? undefined, out: r.lastOut ?? undefined }} /></div></>
      ) : <><hr /><div className="muted">{KIND[r.kind] ?? ""}</div></>}
      {r.remark ? <div className="muted" style={{ marginTop: 8, fontSize: 11.5 }}>Remark: {r.remark}</div> : null}
      {r.note ? <div style={{ marginTop: 6, fontSize: 11.5, color: "#b7791f" }}>Regularized: {r.note}</div> : null}
      {r.leave ? <div style={{ marginTop: 6, fontSize: 11.5 }}><span className={`pill ${cap(r.leave.status)}`}>{cap(r.leave.status)}</span> {r.leave.type}{r.leave.portion === 0.5 ? ` (${r.leave.half})` : ""}</div> : null}
      {r.pending.map((p) => <div key={p.id} style={{ marginTop: 6, fontSize: 11.5 }}><span className="pill Pending">Pending</span> {p.label} request</div>)}
    </div>
  );
}
function PairCells({ q }: { q: { in?: string; out?: string } }) {
  return (<><span className="in">{q.in ? <I.inA /> : null}</span><span>{q.in ? t12(q.in) : "MISSING"}</span><span className="out">{q.out ? <I.outA /> : null}</span><span>{q.out ? t12(q.out) : "MISSING"}</span></>);
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function AttLog({ rows, view, calMonth, today, ctx }: { rows: AttRow[]; view: "list" | "cal"; calMonth: string; today: string; ctx: Ctx }) {
  const [pop, setPop] = useState<{ i: number; at: DOMRect } | null>(null);
  const show = (i: number) => (el: HTMLElement) => setPop({ i, at: el.getBoundingClientRect() });
  const hide = () => setPop(null);
  const hov = (i: number) => ({ onMouseEnter: (e: React.MouseEvent<HTMLElement>) => show(i)(e.currentTarget), onMouseLeave: hide });

  const popEl = pop && rows[pop.i] ? <Pop r={rows[pop.i]} at={pop.at} shiftLabel={ctx.shiftLabel} /> : null;

  if (view === "cal") {
    const [y, m] = calMonth.split("-").map(Number);
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const map = new Map(rows.map((r, i) => [r.date, i]));
    const lead = (firstDow + 6) % 7;
    const label: Record<string, string> = { present: "Present", woff: "W-Off", leave: "Leave", holiday: "Holiday", wfh: "WFH", on_duty: "On Duty", absent: "Absent", none: "No entries", today: "Today" };
    return (
      <div className="cal" onMouseLeave={hide}>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="dh">{d}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={`o${i}`} className="c out" />)}
        {Array.from({ length: dim }, (_, k) => {
          const key = `${y}-${pad(m)}-${pad(k + 1)}`;
          const i = map.get(key);
          const r = i != null ? rows[i] : null;
          return (
            <div key={key} className={`c ${key === today ? "today" : ""} ${!r ? "out" : ""}`} {...(i != null ? hov(i) : {})}>
              <span className="n">{k + 1}</span>
              {r ? <span className={`chip ${r.kind === "on_duty" ? "wfh" : r.kind}`}>{label[r.kind]}{r.kind === "holiday" && r.holiday ? ` · ${r.holiday}` : ""}</span> : null}
              {r?.firstIn ? <span className="muted" style={{ fontSize: 11 }}>{t12(r.firstIn).replace(/:\d\d /, " ")} – {r.lastOut ? t12(r.lastOut).replace(/:\d\d /, " ") : "—"}</span> : null}
              {r?.lateMin ? <span style={{ fontSize: 11, color: "var(--warn)" }}>{hms(r.lateMin * 60)} late</span> : null}
            </div>
          );
        })}
        {popEl}
      </div>
    );
  }

  if (!rows.length) return <div className="empty">No days to show for this period (before date of joining).</div>;
  return (
    <div className="scroll-x">
      <table className="att">
        <thead><tr><th>Date</th><th>Attendance visual</th><th>Effective hours</th><th>Break taken</th><th>Gross hours</th><th>Arrival</th><th style={{ textAlign: "right" }}>Log</th></tr></thead>
        <tbody>
          {rows.map((r, i) => {
            const lv = r.leave;
            const tags = (
              <>
                {r.note || r.locked ? <span className="tag reg" data-tip={r.note || "Regularized by HR"}>REGULARIZED</span> : null}
                {lv && lv.status === "pending" ? <span className="tag pend">LEAVE PENDING</span> : null}
                {r.pending.map((p) => <span key={p.id} className="tag pend">{p.label.toUpperCase()} PENDING</span>)}
              </>
            );
            const md = menuDay(r);
            const kebab = (ico?: React.ReactNode) => {
              const menu = <DayMenu day={md} employeeId={ctx.employeeId} who={ctx.who} self={ctx.self} admin={ctx.admin} rules={ctx.rules} onHover={ico ? undefined : show(i)} onLeave={ico ? undefined : hide} />;
              return <td className="actc">{ico}{menu}{!ico && !hasActions(md, ctx) ? <span className="logico none" {...hov(i)}><I.dots /></span> : null}</td>;
            };
            const date = <td style={{ width: 150 }}>{fDshort(r.date)}{r.kind === "woff" ? <span className="tag woff">W-OFF</span> : r.kind === "holiday" ? <span className="tag hol">HOLIDAY</span> : r.kind === "leave" ? <span className="tag leave">LEAVE</span> : r.kind === "wfh" ? <span className="tag wfh">WFH</span> : r.kind === "on_duty" ? <span className="tag wfh">OD</span> : r.kind === "absent" ? <span className="tag abs">ABSENT</span> : null}
              {r.kind === "present" && lv && lv.portion === 0.5 && lv.status !== "pending" ? <span className="tag half">½ LEAVE</span> : null}{tags}</td>;
            if (r.kind === "woff") return <tr key={r.date} className="woff">{date}<td colSpan={5} className="center">Full day Weekly-off</td>{kebab()}</tr>;
            if (r.kind === "holiday") return <tr key={r.date} className="hol">{date}<td colSpan={5} className="center">{r.holiday || "Holiday"}</td>{kebab()}</tr>;
            if (r.kind === "leave") return <tr key={r.date} className="leave">{date}<td colSpan={5} className="center">{lv ? `${lv.type}${lv.portion === 0.5 ? ` (${lv.half})` : ""}` : r.remark || "Leave"}</td>{kebab()}</tr>;
            if (r.kind === "wfh" || r.kind === "on_duty") return <tr key={r.date} className="wfh">{date}<td colSpan={5} className="center">{r.kind === "wfh" ? "Work From Home" : "On Duty"}{/ - (first|second) half$/i.test(r.remark) ? ` (${r.remark.split(" - ")[1]})` : ""}</td>{kebab()}</tr>;
            if (r.kind === "absent") return <tr key={r.date} className="abs">{date}<td colSpan={5} className="center">Absent · deducted from Earned Leave</td>{kebab()}</tr>;
            if (r.kind === "none" || r.kind === "today") return <tr key={r.date} className="none">{date}<td colSpan={5} className="center">{r.kind === "today" ? "Today · No Time Entries Logged yet" : "No Time Entries Logged"}</td>{kebab()}</tr>;
            const late = (r.lateMin ?? 0) > 0;
            return (
              <tr key={r.date}>
                {date}
                <td><Timeline r={r} shift={ctx.shift} /></td>
                <td><div className="eff"><EffRing min={r.effMin ?? r.grossMin} />{r.effMin != null ? hmin(r.effMin) : r.grossMin ? hmin(r.grossMin) : "0h 0m +"}</div></td>
                <td>{r.breakMin != null ? hmin(r.breakMin) : <span className="muted">—</span>}</td>
                <td>{r.grossMin ? hmin(r.grossMin) : r.firstIn ? "0h 0m +" : "—"}</td>
                <td>{r.firstIn ? <div className="arr">{late ? <><I.late /><span>{hms(r.lateMin! * 60)} late</span></> : <><I.ontime /><span>On time</span></>}</div> : <span className="muted">—</span>}</td>
                {kebab(<span className={`logico ${r.incomplete ? "warn" : "ok"}`} {...hov(i)}>{r.incomplete ? <I.warn /> : <I.check />}</span>)}
              </tr>
            );
          })}
        </tbody>
      </table>
      {popEl}
    </div>
  );
}

function hasActions(d: MenuDay, ctx: Ctx) {
  return (ctx.admin && !d.isFuture) || (d.canLeave && ctx.canApply) || (ctx.self && !d.isFuture && (d.isOff || (!ctx.admin && ctx.rules.regularize) || ctx.rules.late || ctx.rules.early || ctx.rules.mid)) || (ctx.self && !d.isOff && (ctx.rules.wfh || ctx.rules.on_duty)) || !!d.leave || (ctx.self && d.pending.length > 0);
}
