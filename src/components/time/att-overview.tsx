"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { clockPunch } from "@/app/actions/attendance";
import { useNow } from "@/components/home-tiles";
import { toast } from "@/components/toast";
import { MON, hmin, pad } from "@/lib/fmt";

type Stat = { avgMin: number | null; onTime: number | null; days: number };
export type Period = { key: string; label: string };

const fmt12 = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return `${h % 12 || 12}:${pad(m)} ${h < 12 ? "AM" : "PM"}`; };

function Row({ who, s, ic, bg }: { who: string; s: Stat; ic: React.ReactNode; bg: string }) {
  return (
    <div className="as-row">
      <div className="as-who"><span className="as-ic" style={{ background: bg }}>{ic}</span>{who}</div>
      <div className="as-v">{s.avgMin == null ? "—" : hmin(s.avgMin)}</div>
      <div className="as-v">{s.onTime == null ? "—" : `${s.onTime}%`}</div>
    </div>
  );
}

/** Keka "Attendance Stats": Me vs My Team, average hours a day and on-time arrival, for a chosen period. */
export function AttStats({ me, team, teamLabel, period, periods, hrefFor, tip }: {
  me: Stat; team: Stat | null; teamLabel: string; period: string; periods: Period[]; hrefFor: Record<string, string>; tip: string;
}) {
  const router = useRouter();
  return (
    <div className="card ao-card">
      <div className="as-top">
        <select className="as-sel" aria-label="Period" value={period} onChange={(e) => router.push(hrefFor[e.target.value])}>
          {periods.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <span className="as-info" data-tip={tip} aria-label={tip}>i</span>
      </div>
      <div className="as-row as-h"><div /><div>AVG HRS / DAY</div><div>ON TIME ARRIVAL</div></div>
      <Row who="Me" s={me} bg="#f6b93b" ic={<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#fff" strokeWidth="2"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></svg>} />
      {team ? <Row who={teamLabel} s={team} bg="#5b8fd6" ic={<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#fff" strokeWidth="2"><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c0-3 3-5 6-5s6 2 6 5M15 15c3 0 6 1.5 6 4.5" /></svg>} /> : null}
    </div>
  );
}

/** Keka "Timings": weekday chips, the selected day's shift with its break. */
export function AttTimings({ offs, start, end, breakMin, todayIdx }: { offs: number[]; start: number; end: number; breakMin: number; todayIdx: number }) {
  // Monday-first chips; offs use 0 = Sunday … 6 = Saturday
  const days = [1, 2, 3, 4, 5, 6, 0];
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const [sel, setSel] = useState(todayIdx);
  const off = offs.includes(sel);
  const dur = end - start;
  const b0 = Math.max(0, Math.round((dur - breakMin) / 2));
  const pct = (m: number) => `${(m / dur) * 100}%`;
  return (
    <div className="card ao-card">
      <div className="tm-days">
        {days.map((d) => (
          <button key={d} type="button" className={`tm-d ${d === sel ? "on" : ""} ${offs.includes(d) ? "off" : ""}`} onClick={() => setSel(d)} aria-pressed={d === sel} aria-label={names[d]} data-tip={names[d]}>
            {names[d][0]}
          </button>
        ))}
      </div>
      <div className="tm-body">
        {off ? (
          <div className="tm-off">{sel === todayIdx ? "Today" : names[sel]} is a weekly off.</div>
        ) : (
          <>
            <div className="tm-l">{sel === todayIdx ? "Today" : names[sel]} ({fmt12(start)} - {fmt12(end)})</div>
            <div className="tm-bar" aria-hidden>
              <i style={{ left: 0, width: pct(b0) }} />
              {breakMin ? <i className="br" style={{ left: pct(b0), width: pct(breakMin) }} /> : null}
              <i style={{ left: pct(b0 + breakMin), right: 0 }} />
            </div>
            <div className="tm-f"><span>Duration: {hmin(dur)}</span>{breakMin ? <span data-tip="Planned break">☕ {breakMin} min</span> : null}</div>
          </>
        )}
      </div>
    </div>
  );
}

/** Keka "Actions": live clock, date, web clock-in and the attendance policy. */
export function AttActions({ policyHref, webClock, next }: { policyHref: string; webClock: boolean; next: "IN" | "OUT" | null }) {
  const n = useNow();
  const [pending, start] = useTransition();
  const h = n ? n.h % 12 || 12 : 0;
  return (
    <div className="card ao-card ac">
      <div>
        <div className="ac-clock">{n ? <>{pad(h)}:{pad(n.mi)}:{pad(n.s)} <small>{n.h < 12 ? "AM" : "PM"}</small></> : "--:--:--"}</div>
        <div className="ac-date">{n ? `${n.dow}, ${pad(n.d)} ${MON[n.mo - 1]} ${n.y}` : ""}</div>
        {webClock && next ? (
          <button type="button" className="btn pri sm" style={{ marginTop: 14 }} disabled={pending} onClick={() => start(async () => {
            try { const r = await clockPunch(); toast(r.error ?? r.ok ?? (next === "IN" ? "Clocked in" : "Clocked out"), r.error ? "err" : "ok"); }
            catch { toast("Couldn't save the punch. Try again.", "err"); }
          })}>{pending ? "Saving…" : next === "IN" ? "Web Clock-in" : "Web Clock-out"}</button>
        ) : null}
      </div>
      <Link href={policyHref} className="ac-pol">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>
        Attendance Policy
      </Link>
    </div>
  );
}
