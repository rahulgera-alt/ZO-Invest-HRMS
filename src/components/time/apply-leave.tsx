"use client";
import { createContext, useActionState, useCallback, useContext, useMemo, useState } from "react";
import { applyLeave, type LeaveState } from "@/app/actions/leave";
import { leaveDates, totalDays, round2, type Session } from "@/lib/leave-rules";
import { fD, MONL, n2, pad, plural } from "@/lib/fmt";
import { I } from "@/components/icons";
import { Modal } from "./modal";

export type ApplyType = { id: number; name: string; available: number | null; allowHalfDay: boolean; sandwich: boolean; policy: string; pending: number; annualQuota: number | null };
export type ApplyProps = {
  employeeId: number;
  types: ApplyType[];
  holidays: { date: string; name: string }[];
  weeklyOffs: number[];
  taken: string[];
  minDate: string;
  maxDate: string;
  today: string;
  forName?: string;
};

const Ctx = createContext<{ open: (date?: string) => void } | null>(null);
export const useApplyLeave = () => useContext(Ctx);

/** Holds one Request Leave drawer for the page; buttons and the ⋮ day menu open it (optionally on a date). */
export function ApplyLeaveProvider({ p, children, autoOpen }: { p: ApplyProps | null; children: React.ReactNode; autoOpen?: boolean }) {
  const [at, setAt] = useState<{ date: string; key: number } | null>(autoOpen ? { date: "", key: 0 } : null);
  const [done, setDone] = useState<{ ok: string; sum: string; pending: boolean } | null>(null);
  const open = useCallback((date?: string) => setAt({ date: date ?? "", key: Date.now() }), []);
  const close = useCallback(() => setAt(null), []);
  const value = useMemo(() => (p && p.types.length ? { open } : null), [p, open]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {p ? (
        <Modal open={!!at} onClose={close} drawer title="Request Leave" sub={p.forName ? `for ${p.forName}` : undefined}>
          {at ? <ApplyForm key={at.key} p={p} initial={at.date} onClose={close} onDone={(d) => { setAt(null); setDone(d); }} /> : null}
        </Modal>
      ) : null}
      <Modal open={!!done} onClose={() => setDone(null)} bare>
        {done ? (
          <>
            <div className="done-pop">
              <div className="tick">✓</div>
              <h4>{done.ok}</h4>
              <div className="sum">{done.sum}</div>
              <div className="mail"><I.inbox /><span>{done.pending
                ? <><b>Sent to your manager for approval.</b><br />You&apos;ll see the decision in Leave Requests.</>
                : <><b>Seek approval from your manager on mail as well.</b><br />The HRMS only records your leave; please email your manager for approval.</>}</span></div>
            </div>
            <div className="drawer-f"><button type="button" className="btn pri" onClick={() => setDone(null)}>Okay</button></div>
          </>
        ) : null}
      </Modal>
    </Ctx.Provider>
  );
}

export function ApplyLeaveButton({ label = "Request Leave", className = "btn pri", id }: { label?: string; className?: string; id?: string }) {
  const ctx = useApplyLeave();
  if (!ctx) return null;
  return <button type="button" id={id} className={className} onClick={() => ctx.open()}>{label}</button>;
}

/* ---- built-in date picker, same as the Apps Script calpop ---- */
function CalPop({ which, ym, setYm, from, to, pick, p, hol, taken }: {
  which: "from" | "to"; ym: string; setYm: (s: string) => void; from: string; to: string; pick: (d: string) => void; p: ApplyProps; hol: Map<string, string>; taken: Set<string>;
}) {
  const [y, m] = ym.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const min = which === "to" ? (from || p.minDate) : p.minDate;
  const cells = Array.from({ length: 42 }, (_, i) => {
    const dt = new Date(Date.UTC(y, m - 1, 1 - first + i));
    return { ds: `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`, n: dt.getUTCDate(), dow: dt.getUTCDay(), other: dt.getUTCMonth() !== m - 1 };
  });
  const move = (k: number) => { let yy = y, mm = m + k; if (mm < 1) { mm = 12; yy--; } if (mm > 12) { mm = 1; yy++; } setYm(`${yy}-${pad(mm)}`); };
  return (
    <div className={`calpop ${which === "to" ? "r" : "l"}`} id="calPop" onClick={(e) => e.stopPropagation()}>
      <div className="ch">
        <button type="button" onClick={() => move(-1)} aria-label="Previous month"><I.chevL /></button>
        <b>{MONL[m - 1]}<span>{y}</span></b>
        <button type="button" onClick={() => move(1)} aria-label="Next month"><I.chevR /></button>
      </div>
      <div className="cg">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="dw">{d}</div>)}
        {cells.map((c) => {
          const cls = [c.other ? "oth" : "", c.ds === p.today ? "tod" : "", c.ds === from || c.ds === to ? "sel" : from && to && c.ds > from && c.ds < to ? "inr" : "",
            !c.other && hol.has(c.ds) ? "hol" : "", !c.other && p.weeklyOffs.includes(c.dow) ? "off" : "", taken.has(c.ds) ? "taken" : ""].join(" ");
          const tip = hol.get(c.ds) ?? (taken.has(c.ds) ? "Leave already applied" : "");
          return (
            <button key={c.ds} type="button" className={cls} disabled={c.ds < min || c.ds > p.maxDate} title={tip || undefined}
              aria-label={`${fD(c.ds)}${tip ? `, ${tip}` : ""}`} onClick={() => pick(c.ds)}>{c.n}</button>
          );
        })}
      </div>
      <div className="leg"><span style={{ color: "#c46a35", fontWeight: 600 }}>Holiday</span><span style={{ color: "var(--woff-ink)" }}>Weekly off</span><span style={{ textDecoration: "line-through" }}>On leave</span></div>
    </div>
  );
}

function ApplyForm({ p, initial, onClose, onDone }: { p: ApplyProps; initial: string; onClose: () => void; onDone: (d: { ok: string; sum: string; pending: boolean }) => void }) {
  const [from, setFrom] = useState(initial);
  const [to, setTo] = useState(initial);
  const [typeId, setTypeId] = useState<number | null>(p.types.length === 1 ? p.types[0].id : null);
  const [mode, setMode] = useState<"full" | "custom">("full");
  const [fsx, setFs] = useState<Session>("First Half");
  const [tsx, setTs] = useState<Session>("Second Half");
  const [cal, setCal] = useState<"from" | "to" | null>(null);
  const [ym, setYm] = useState((initial || p.today).slice(0, 7));
  const [selOpen, setSelOpen] = useState(false);
  const [err, setErr] = useState("");
  const type = p.types.find((t) => t.id === typeId);
  const halfOk = type?.allowHalfDay !== false;
  const fs: Session = mode === "full" || !halfOk ? "First Half" : fsx;
  const ts: Session = mode === "full" || !halfOk ? "Second Half" : tsx;
  const hol = useMemo(() => new Map(p.holidays.map((h) => [h.date, h.name])), [p.holidays]);
  const taken = useMemo(() => new Set(p.taken), [p.taken]);
  const sandwich = type?.sandwich ?? true;

  const preview = (() => {
    if (!from || !to) return { days: 0, offN: 0, work: 0, invalid: false };
    try {
      const d = leaveDates(from, to, fs, ts, new Set(hol.keys()), p.weeklyOffs, sandwich);
      const work = d.filter((x) => !x.off).length;
      return { days: work ? totalDays(d) : 0, offN: work ? d.filter((x) => x.off && x.portion > 0).length : 0, work, invalid: false };
    } catch { return { days: 0, offN: 0, work: 0, invalid: true }; }
  })();

  const [state, action, pending] = useActionState<LeaveState, FormData>(async (prev, fd) => {
    const r = await applyLeave(prev, fd);
    if (r?.ok) {
      const range = from === to ? fD(from) : `${fD(from)} – ${fD(to)}`;
      onDone({ ok: r.ok, sum: `${type?.name ?? "Leave"} · ${range} · ${plural(preview.days, "day")}`, pending: r.ok === "Leave requested" });
    }
    return r;
  }, undefined);
  const shownErr = err || state?.error || "";

  const openCal = (w: "from" | "to") => {
    if (cal === w) { setCal(null); return; }
    setCal(w);
    setYm(((w === "to" ? to : from) || from || p.today).slice(0, 7));
  };
  const pick = (d: string) => {
    if (cal === "from") { setFrom(d); if (!to || to < d) setTo(d); setCal("to"); }
    else { setTo(d); if (!from || from > d) setFrom(d); setCal(null); }
    setErr("");
  };

  const validate = () => {
    if (!from || !to) return "Select From and To dates.";
    if (!type) return "Select the type of leave.";
    if (preview.invalid) return "Invalid half-day selection.";
    if (!preview.days) return "Select at least one working day. Weekly offs and holidays count only when they fall between leave days.";
    const clash = [...taken].filter((d) => d >= from && d <= to && !(hol.has(d) || p.weeklyOffs.includes(new Date(`${d}T00:00:00Z`).getUTCDay())));
    if (clash.length) return `Leave already exists on ${clash.slice(0, 3).map(fD).join(", ")}. Cancel it first.`;
    if (type.available != null && type.available <= 0) return `No leave balance. ${type.name} cannot be applied when the balance is zero or negative.`;
    if (type.available != null && preview.days > type.available) return `Insufficient balance: requesting ${preview.days} days, ${n2(Math.max(0, type.available))} available after pending requests.`;
    return "";
  };

  return (
    <form action={action} onSubmit={(e) => { const m = validate(); if (m) { e.preventDefault(); setErr(m); } else setErr(""); }} onClick={() => { setCal(null); setSelOpen(false); }}>
      <input type="hidden" name="employeeId" value={p.employeeId} />
      <input type="hidden" name="leaveTypeId" value={typeId ?? ""} />
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to} />
      <input type="hidden" name="fromSession" value={fs} />
      <input type="hidden" name="toSession" value={ts} />
      <div className="drawer-b" id="drawerB">
        <div className="calwrap" id="calWrap" onClick={(e) => e.stopPropagation()}>
          <div className="dates">
            <button type="button" className={`dp ${cal === "from" ? "act" : ""}`} onClick={() => openCal("from")}><span>From</span><b>{from ? fD(from) : "Select date"}</b></button>
            <div className="cnt">{preview.days > 0 ? plural(preview.days, "day") : "0 days"}</div>
            <button type="button" className={`dp ${cal === "to" ? "act" : ""}`} onClick={() => openCal("to")}><span>To</span><b>{to ? fD(to) : "Select date"}</b></button>
          </div>
          {cal ? <CalPop which={cal} ym={ym} setYm={setYm} from={from} to={to} pick={pick} p={p} hol={hol} taken={taken} /> : null}
        </div>
        {preview.offN ? (
          <div className="sandw"><I.info /><span><b>{plural(preview.offN, "weekly off/holiday", "weekly offs/holidays")}</b> {preview.offN === 1 ? "falls" : "fall"} between your leave days and {preview.offN === 1 ? "is" : "are"} counted as leave (sandwich rule).</span></div>
        ) : null}

        <div className="fld"><label>Select type of leave you want to apply</label>
          <div className={`sel ${selOpen ? "open" : ""}`} id="typeSel">
            <button className="sel-btn" type="button" onClick={(e) => { e.stopPropagation(); setSelOpen((o) => !o); }} aria-haspopup="listbox" aria-expanded={selOpen}>
              {type ? <span>{type.name} <small>- {availText(type)}</small></span> : <span className="ph">Select</span>}<I.down />
            </button>
            <div className="sel-list" role="listbox">
              {p.types.map((t) => {
                const dis = t.available != null && t.available <= 0;
                return (
                  <button key={t.id} type="button" role="option" aria-selected={t.id === typeId} className={dis ? "dis" : ""} onClick={(e) => {
                    e.stopPropagation(); setSelOpen(false);
                    if (dis) { setErr(`No leave balance. ${t.name} cannot be applied when the balance is zero or negative.`); return; }
                    setTypeId(t.id); setErr("");
                    if (!t.allowHalfDay) setMode("full");
                  }}>{t.name}<small>{availText(t)}</small></button>
                );
              })}
            </div>
          </div>
          <div className={`expand ${type ? "open" : ""}`}><div>{type ? <Policy t={type} /> : null}</div></div>
        </div>

        {from && to ? (
          <div>
            <div className="segbtn">
              <button type="button" className={mode === "full" ? "on" : ""} onClick={() => setMode("full")}>Full days</button>
              <button type="button" className={mode === "custom" ? "on" : ""} disabled={!halfOk} data-tip={halfOk ? undefined : `${type?.name} is for full days only`} onClick={() => setMode("custom")}>Custom</button>
            </div>
            <div className={`expand ${mode === "custom" && halfOk ? "open" : ""}`}><div><div className="custom">
              <div><span>From {fD(from)}</span><select className="inp" value={fsx} onChange={(e) => setFs(e.target.value as Session)}><option>First Half</option><option>Second Half</option></select></div>
              <div style={{ paddingBottom: 10 }} className="muted">–</div>
              <div><span>To {fD(to)}</span><select className="inp" value={tsx} onChange={(e) => setTs(e.target.value as Session)}><option>First Half</option><option>Second Half</option></select></div>
            </div></div></div>
            <div className="reqsum" style={{ marginTop: 12 }}><I.clock />
              {preview.invalid ? <span style={{ color: "var(--bad)" }}>Invalid half-day selection</span>
                : !preview.days ? "Select at least one working day"
                : <span>You are requesting for <b>{plural(preview.days, "day")}</b> of leave{preview.offN ? <span className="muted"> (includes {plural(preview.offN, "weekly off/holiday", "weekly offs/holidays")})</span> : null}</span>}
            </div>
          </div>
        ) : null}

        <div className={`err ${shownErr ? "show" : ""}`} role="alert">{shownErr}</div>
        <div className="fld"><label htmlFor="note">Note</label><textarea className="inp" id="note" name="note" placeholder="Type here" maxLength={1000} /></div>
      </div>
      <div className="drawer-f">
        <button type="button" className="btn out" onClick={onClose}>Cancel</button>
        <button className="btn pri" id="reqSubmit" disabled={pending}>{pending ? <><span className="spinner" /> Applying</> : "Apply"}</button>
      </div>
    </form>
  );
}

function availText(t: ApplyType) {
  if (t.available == null) return "Unlimited";
  return t.available > 0 ? `${n2(round2(t.available))} days available` : "No leave balance";
}

function Policy({ t }: { t: ApplyType }) {
  if (t.available != null && t.available <= 0) {
    return <div className="policy bad">No leave balance. Your {t.name} balance is {n2(t.available)} days, so this leave type cannot be applied.</div>;
  }
  return (
    <div className="policy">
      {t.policy}{t.policy ? " " : ""}
      {t.available != null ? <>Available now: <b>{n2(t.available)}</b>{t.pending ? ` (${n2(t.pending)} pending approval)` : ""}.</> : null}
    </div>
  );
}
