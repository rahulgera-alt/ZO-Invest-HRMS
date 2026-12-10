"use client";
import Link from "next/link";
import { useState, useSyncExternalStore, useTransition } from "react";
import { clockPunch } from "@/app/actions/attendance";
import { MON, MONTH_COLORS, fDlong, pad, dayName } from "@/lib/fmt";
import { Modal } from "@/components/time/modal";
import { toast } from "@/components/toast";

/* ---- Time Today tile: live IST clock (Apps Script timeTileHtml) + web clock-in ---- */
const sub = (cb: () => void) => { const id = setInterval(cb, 1000); return () => clearInterval(id); };
const istParts = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", year: "numeric", month: "numeric", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date());

export function useNow() {
  const s = useSyncExternalStore(sub, istParts, () => "");
  if (!s) return null;
  const m = /(\w+), (\d+)\/(\d+)\/(\d+), (\d+):(\d+):(\d+)/.exec(s);
  if (!m) return null;
  return { dow: m[1], d: Number(m[2]), mo: Number(m[3]), y: Number(m[4]), h: Number(m[5]), mi: Number(m[6]), s: Number(m[7]) };
}

export function TimeTile({ shift, meta, next, webClock }: { shift: string; meta: string[]; next: "IN" | "OUT"; webClock: boolean }) {
  const n = useNow();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const h = n ? n.h % 12 || 12 : 0;
  return (
    <div className="tile t-time card" id="timeTile">
      <div className="t-h"><span>Time Today{n ? ` - ${n.dow}, ${pad(n.d)} ${MON[n.mo - 1]} ${n.y}` : ""}</span><Link href="/me/attendance">View All</Link></div>
      <div className="lbl">CURRENT TIME</div>
      <div className="clock">{n ? <>{pad(h)}:{pad(n.mi)}<small>:{pad(n.s)} {n.h < 12 ? "AM" : "PM"}</small></> : <>--:--<small>:--</small></>}</div>
      <div className="meta"><span>General Shift · {shift}</span>{meta.map((m) => <span key={m}>{m}</span>)}</div>
      {webClock ? (
        <div className="actions">
          <button type="button" className="btn-w" disabled={pending} onClick={() => start(async () => {
            setErr(null);
            try { const r = await clockPunch(); if (r.error) setErr(r.error); else toast(r.ok ?? (next === "IN" ? "Clocked in" : "Clocked out")); }
            catch { setErr("Couldn't save the punch. Try again."); }
          })}>{pending ? "Saving…" : next === "IN" ? "Web Clock-in" : "Web Clock-out"}</button>
          {err ? <span className="er">{err}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/* ---- Holidays tile with themed gradient + art, ‹ › to browse, View All modal ---- */
function holidayTheme(name: string): [string, string] {
  const n = name.toLowerCase();
  if (/christmas/.test(n)) return ["linear-gradient(120deg,#e53935,#ef5350)", "tree"];
  if (/diwali/.test(n)) return ["linear-gradient(120deg,#f57c00,#ffb300)", "diya"];
  if (/holi/.test(n)) return ["linear-gradient(120deg,#ec407a,#7e57c2 55%,#26a69a)", "splash"];
  if (/republic|independence|gandhi/.test(n)) return ["linear-gradient(120deg,#ff9933,#f4b183 48%,#7cb87c)", "flag"];
  if (/eid|bakrid/.test(n)) return ["linear-gradient(120deg,#00796b,#26a69a)", "moon"];
  if (/raksha/.test(n)) return ["linear-gradient(120deg,#d81b60,#f06292)", "splash"];
  if (/dussehra/.test(n)) return ["linear-gradient(120deg,#bf360c,#ff7043)", "diya"];
  if (/new year/.test(n)) return ["linear-gradient(120deg,#283593,#5c6bc0)", "stars"];
  return ["linear-gradient(120deg,#5a4bbd,#8b7de6)", "stars"];
}
function HolidayArt({ kind }: { kind: string }) {
  const dots = kind === "tree" ? Array.from({ length: 26 }, (_, i) => <circle key={i} cx={(i * 37) % 118} cy={(i * 53) % 96} r={i % 3 ? 1 : 1.6} fill="rgba(0,0,0,.35)" />) : null;
  const shapes: Record<string, React.ReactNode> = {
    tree: <><path d="M60 8 L64 16 L72 16 L66 21 L68 29 L60 24 L52 29 L54 21 L48 16 L56 16Z" fill="none" stroke="#ffd54f" strokeWidth="1.6" /><path d="M60 28 C 52 40, 44 46, 40 52 C 50 50, 44 60, 34 70 C 48 68, 40 80, 24 92 L 96 92 C 80 80, 72 68, 86 70 C 76 60, 70 50, 80 52 C 76 46, 68 40, 60 28Z" fill="none" stroke="#ffd54f" strokeWidth="1.8" /></>,
    diya: <><path d="M30 70 Q60 100 90 70 Z" fill="none" stroke="#fff3c4" strokeWidth="2" /><path d="M60 64 C 52 52, 58 40, 60 30 C 62 40, 68 52, 60 64Z" fill="#fff3c4" opacity=".9" /></>,
    splash: <><circle cx="40" cy="40" r="14" fill="rgba(255,255,255,.25)" /><circle cx="78" cy="56" r="20" fill="rgba(255,255,255,.18)" /><circle cx="58" cy="82" r="9" fill="rgba(255,255,255,.3)" /></>,
    flag: <><path d="M40 20v74" stroke="#fff" strokeWidth="2" /><rect x="41" y="22" width="52" height="11" fill="#ff9933" /><rect x="41" y="33" width="52" height="11" fill="#fff" /><rect x="41" y="44" width="52" height="11" fill="#138808" /><circle cx="67" cy="38.5" r="4" fill="none" stroke="#000080" strokeWidth="1.2" /></>,
    moon: <><path d="M70 20a30 30 0 1 0 22 50 26 26 0 1 1-22-50z" fill="none" stroke="#fff" strokeWidth="2" /><path d="M92 28l2 5 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1z" fill="#fff" /></>,
    stars: <><path d="M60 20l4 10 10 1-8 6 3 10-9-6-9 6 3-10-8-6 10-1z" fill="none" stroke="#fff" strokeWidth="1.6" /><path d="M90 60l2 5 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1z" fill="#fff" opacity=".7" /></>,
  };
  return <svg className="art" viewBox="0 0 120 96">{dots}{shapes[kind]}</svg>;
}

type Hol = { date: string; name: string };

export function HolidayTile({ holidays, today }: { holidays: Hol[]; today: string }) {
  const first = holidays.findIndex((h) => h.date >= today);
  const [i, setI] = useState(first < 0 ? holidays.length - 1 : first);
  const [all, setAll] = useState(false);
  if (!holidays.length) {
    return <div className="tile t-hol" id="holTile" style={{ background: "linear-gradient(120deg,#5a4bbd,#8b7de6)" }}><div className="t-h"><span>Holidays</span></div><div className="hname">No holidays configured</div></div>;
  }
  const x = holidays[i];
  const [bg, art] = holidayTheme(x.name);
  const diff = Math.round((Date.parse(`${x.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5);
  const when = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : diff > 1 ? `in ${diff} days` : "Past";
  return (
    <div className="tile t-hol" id="holTile" style={{ background: bg }}>
      <HolidayArt kind={art} />
      <div className="t-h" style={{ position: "relative", zIndex: 1 }}><span>Holidays</span><button type="button" onClick={() => setAll(true)}>View All</button></div>
      <div className="hname">
        <button type="button" className="arrow" aria-label="Previous" style={{ visibility: i <= 0 ? "hidden" : undefined }} onClick={() => setI(Math.max(0, i - 1))}>‹</button>
        {x.name}
        <button type="button" className="arrow" aria-label="Next" style={{ visibility: i >= holidays.length - 1 ? "hidden" : undefined }} onClick={() => setI(Math.min(holidays.length - 1, i + 1))}>›</button>
      </div>
      <div className="hdate">{fDlong(x.date)}<span className="hwhen">{when}</span></div>
      <HolidaysModal open={all} onClose={() => setAll(false)} holidays={holidays} today={today} />
    </div>
  );
}

export function HolidaysModal({ open, onClose, holidays, today }: { open: boolean; onClose: () => void; holidays: Hol[]; today: string }) {
  const years = [...new Set(holidays.map((h) => h.date.slice(0, 4)))].sort();
  const [year, setYear] = useState(years.includes(today.slice(0, 4)) ? today.slice(0, 4) : years.at(-1) ?? today.slice(0, 4));
  const list = holidays.filter((h) => h.date.startsWith(year));
  const nextI = list.findIndex((h) => h.date >= today);
  const yi = years.indexOf(year);
  const half = Math.ceil(list.length / 2);
  return (
    <Modal open={open} onClose={onClose} title={<>Holidays</>} sub={
      <span className="yrnav"><button type="button" style={{ visibility: yi <= 0 ? "hidden" : undefined }} onClick={() => setYear(years[yi - 1])}>‹</button><b style={{ fontWeight: 500, color: "var(--text)" }}>{year}</b><button type="button" style={{ visibility: yi >= years.length - 1 ? "hidden" : undefined }} onClick={() => setYear(years[yi + 1])}>›</button></span>
    }>
      <div className="modal-b">
        {list.length ? (
          <div className="hol-grid" style={{ gridTemplateRows: `repeat(${half},auto)` }}>
            {list.map((h, k) => {
              const mo = Number(h.date.slice(5, 7)) - 1;
              return (
                <div key={h.date + h.name} className={`hol-item ${h.date < today ? "past" : ""} ${k === nextI ? "next" : ""}`}>
                  <div className="cal-ic"><div className="m" style={{ background: k === nextI ? "#4b8fd6" : MONTH_COLORS[mo] }}>{MON[mo].toUpperCase()}</div><div className="d">{h.date.slice(8)}</div></div>
                  <div><div className="hn">{h.name}</div><div className="hd">{dayName(h.date)}</div></div>
                </div>
              );
            })}
          </div>
        ) : <div className="empty">No holidays for this year.</div>}
      </div>
    </Modal>
  );
}

