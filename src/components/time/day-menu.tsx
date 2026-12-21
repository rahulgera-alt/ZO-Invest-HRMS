"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { requestAttendance, adminRegularize, cancelAttendanceRequest, type ActState } from "@/app/actions/attendance";
import { REG_STATUSES } from "@/lib/att-constants";
import type { RequestRules } from "@/lib/policy-config";
import { fD, t12 } from "@/lib/fmt";
import { useFormAction } from "@/components/use-form";
import { I } from "@/components/icons";
import { toast } from "@/components/toast";
import { Modal } from "./modal";
import { CancelLeaveDialog } from "./cancel-leave";
import { useApplyLeave } from "./apply-leave";

type Kind = "regularize" | "wfh" | "on_duty" | "partial_day" | "comp_off";
export type MenuDay = {
  date: string;
  dow: string;
  firstIn: string | null;
  lastOut: string | null;
  remark: string;
  note: string;
  isOff: boolean;
  isFuture: boolean;
  canLeave: boolean;
  leave: { id: number; type: string; status: string } | null;
  pending: { id: number; label: string }[];
};

const TITLES: Record<Kind, string> = {
  regularize: "Request attendance regularization",
  wfh: "Request work from home",
  on_duty: "Request on duty",
  partial_day: "Request partial day",
  comp_off: "Request comp off",
};

function Cur({ who, day }: { who: string; day: MenuDay }) {
  const now = day.firstIn || day.lastOut ? `First In ${day.firstIn ? t12(day.firstIn) : "MISSING"} · Last Out ${day.lastOut ? t12(day.lastOut) : "MISSING"}` : "No time entries logged";
  return (
    <div className="cur"><b style={{ color: "var(--text)" }}>{who}</b> · {fD(day.date)} ({day.dow})<br />Currently: {day.remark || "Not marked"} · {now}
      {day.note ? <><br />Last regularization: {day.note}</> : null}</div>
  );
}

function RequestForm({ kind, day, employeeId, who, rules, onClose }: { rules: RequestRules; kind: Kind; day: MenuDay; employeeId: number; who: string; onClose: () => void }) {
  const [state, submit, pending] = useFormAction<ActState>(async (prev, fd) => {
    const r = await requestAttendance(prev, fd);
    if (r?.ok) { toast(r.ok); onClose(); }
    return r;
  }, undefined);
  return (
    <form onSubmit={submit}>
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="from" value={day.date} />
      <div className="modal-b regf">
        <Cur who={who} day={day} />
        {kind === "regularize" ? (
          <div className="row2">
            <div><label htmlFor="rq-in">First In <span className="req">*</span></label><input className="inp" id="rq-in" type="time" name="firstIn" required defaultValue={day.firstIn?.slice(0, 5) ?? "10:00"} /></div>
            <div><label htmlFor="rq-out">Last Out <span className="req">*</span></label><input className="inp" id="rq-out" type="time" name="lastOut" required defaultValue={day.lastOut?.slice(0, 5) ?? "19:00"} /></div>
          </div>
        ) : null}
        {kind === "wfh" || kind === "on_duty" ? (
          <>
            <div className="row2">
              <div><label htmlFor="rq-to">Until</label><input className="inp" id="rq-to" type="date" name="to" min={day.date} defaultValue={day.date} /></div>
              {(kind === "wfh" ? rules.wfhHalf : rules.odHalf) ? (
                <div><label htmlFor="rq-half">Duration</label><select className="inp" id="rq-half" name="half" defaultValue=""><option value="">Full day</option><option>First Half</option><option>Second Half</option></select></div>
              ) : null}
            </div>
            {(kind === "wfh" ? rules.wfhFile : rules.odFile) ? (
              <div><label htmlFor="rq-file">Attachment <span className="req">*</span></label><input className="inp" id="rq-file" type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg,.webp" /></div>
            ) : null}
          </>
        ) : null}
        {kind === "partial_day" ? (
          <div className="row2">
            <div><label htmlFor="rq-when">When</label>
              <select className="inp" id="rq-when" name="when">
                {rules.late ? <option value="late_arrival">Late arrival</option> : null}{rules.early ? <option value="early_leaving">Leaving early</option> : null}{rules.mid ? <option value="mid_day">During the day</option> : null}
              </select></div>
            <div><label htmlFor="rq-min">Duration</label>
              <select className="inp" id="rq-min" name="minutes" defaultValue="60">
                {[30, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} hr${m > 60 ? "s" : ""}`}</option>)}
              </select></div>
          </div>
        ) : null}
        {kind === "comp_off" ? (
          <div><label htmlFor="rq-p">Worked</label><select className="inp" id="rq-p" name="portion" defaultValue="1"><option value="1">Full day</option><option value="0.5">Half day</option></select></div>
        ) : null}
        <div><label htmlFor="rq-reason">Reason <span className="req">*</span></label>
          <textarea className="inp" id="rq-reason" name="reason" required minLength={3} maxLength={500} autoFocus
            placeholder={kind === "regularize" ? "e.g. Biometric not working, punched on register" : kind === "comp_off" ? "What you worked on" : "Reason"} />
          <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>Goes to your manager&apos;s Inbox for approval. You&apos;ll see it on this day until they decide.</div></div>
        <div className={`err ${state?.error ? "show" : ""}`} role="alert">{state?.error}</div>
      </div>
      <div className="drawer-f">
        <button type="button" className="btn out" onClick={onClose}>Cancel</button>
        <button className="btn pri" disabled={pending}>{pending ? <span className="spinner" /> : "Send request"}</button>
      </div>
    </form>
  );
}

const TIMED = ["Present", "On Duty", "Cosec issue", "Leave - First Half", "Leave - Second Half"];
function AdminRegForm({ day, employeeId, who, onClose }: { day: MenuDay; employeeId: number; who: string; onClose: () => void }) {
  const [state, action, pending] = useActionState<ActState, FormData>(async (prev, fd) => {
    const r = await adminRegularize(prev, fd);
    if (r?.ok) { toast(r.ok); onClose(); }
    return r;
  }, undefined);
  const [status, setStatus] = useState(day.remark && (REG_STATUSES as readonly string[]).includes(day.remark) ? day.remark : "Present");
  const timed = TIMED.includes(status) || status.startsWith("Leave -");
  return (
    <form action={action}>
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="date" value={day.date} />
      <div className="modal-b regf">
        <Cur who={who} day={day} />
        <div><label htmlFor="rgSt">Attendance status <span className="req">*</span></label>
          <select className="inp" id="rgSt" name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
            {REG_STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select></div>
        {timed ? (
          <div className="row2">
            <div><label htmlFor="rgIn">First In</label><input type="time" className="inp" id="rgIn" name="firstIn" defaultValue={day.firstIn?.slice(0, 5) ?? "10:00"} /></div>
            <div><label htmlFor="rgOut">Last Out</label><input type="time" className="inp" id="rgOut" name="lastOut" defaultValue={day.lastOut?.slice(0, 5) ?? "19:00"} /></div>
          </div>
        ) : null}
        <div><label htmlFor="rgC">Comment <span className="req">*</span></label>
          <textarea className="inp" id="rgC" name="comment" required minLength={3} maxLength={500} autoFocus placeholder="Reason for regularization, e.g. Biometric not working, punched on register" />
          <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>Applied at once and locked, so the COSEC sync never overwrites it. Saved with your name in the audit log.</div></div>
        <div className={`err ${state?.error ? "show" : ""}`} role="alert">{state?.error}</div>
      </div>
      <div className="drawer-f">
        <button type="button" className="btn out" onClick={onClose}>Cancel</button>
        <button className="btn pri" id="rgSave" disabled={pending}>{pending ? <span className="spinner" /> : "Regularize"}</button>
      </div>
    </form>
  );
}

/** ⋮ menu on one attendance day (Apps Script rowActions / openRowMenu). */
export function DayMenu({ day, employeeId, who, self, admin, rules, onHover, onLeave, quick }: {
  /** Inbox tasks: show Regularize and Request Leave as buttons, the rest stays in the ⋮ menu. */
  quick?: boolean;
  rules: RequestRules;
  day: MenuDay; employeeId: number; who: string; self: boolean; admin: boolean; onHover?: (el: HTMLElement) => void; onLeave?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [dlg, setDlg] = useState<Kind | "admin" | "cancel" | null>(null);
  const [busy, start] = useTransition();
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const apply = useApplyLeave();

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const s = () => setOpen(false);
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    window.addEventListener("scroll", s, true);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); window.removeEventListener("scroll", s, true); };
  }, [open]);

  const items: { label: string; run: () => void; danger?: boolean }[] = [];
  const pick = (d: typeof dlg) => () => { setOpen(false); setDlg(d); };
  if (admin && !day.isFuture) items.push({ label: "Regularize", run: pick("admin") });
  if (apply && day.canLeave) items.push({ label: "Request Leave", run: () => { setOpen(false); apply.open(day.date); } });
  if (self && !day.isFuture && !admin && rules.regularize) items.push({ label: "Request Regularization", run: pick("regularize") });
  if (self && !day.isFuture && day.isOff) items.push({ label: "Request Comp Off", run: pick("comp_off") });
  if (self && !day.isFuture && !day.isOff && (rules.late || rules.early || rules.mid)) items.push({ label: "Request Partial Day", run: pick("partial_day") });
  if (self && !day.isOff) {
    if (rules.wfh) items.push({ label: "Request Work From Home", run: pick("wfh") });
    if (rules.on_duty) items.push({ label: "Request On Duty", run: pick("on_duty") });
  }
  if ((self || admin) && day.leave && ["recorded", "approved", "pending"].includes(day.leave.status)) items.push({ label: "Cancel Leave", run: pick("cancel"), danger: true });
  if (self) for (const p of day.pending) {
    items.push({
      label: `Withdraw ${p.label} request`, danger: true,
      run: () => start(async () => {
        setOpen(false);
        const fd = new FormData(); fd.set("id", String(p.id));
        const r = await cancelAttendanceRequest(fd);
        toast(r.error ?? r.ok ?? "Request withdrawn", r.error ? "err" : "ok");
      }),
    });
  }
  const close = () => setDlg(null);
  if (!items.length) return null;
  const shownAsButtons = quick ? items.filter((x) => /Regulariz|^Request Leave$/.test(x.label)) : [];
  const inMenu = items.filter((x) => !shownAsButtons.includes(x));

  return (
    <>
      {shownAsButtons.map((x) => <button key={x.label} type="button" className={`btn ${x.label === "Request Leave" ? "out" : "pri"}`} onClick={x.run}>{x.label === "Request Leave" ? x.label : "Regularize"}</button>)}
      {inMenu.length ? <button ref={btn} type="button" className={`kebab ${open ? "on" : ""}`} aria-label={`Actions for ${day.date}`} aria-haspopup="menu" aria-expanded={open} disabled={busy}
        onMouseEnter={(e) => { if (!open) onHover?.(e.currentTarget); }} onMouseLeave={onLeave}
        onClick={(e) => {
          e.stopPropagation(); onLeave?.();
          if (open) { setOpen(false); return; }
          const rc = e.currentTarget.getBoundingClientRect();
          const h = inMenu.length * 38 + 8;
          setPos({ top: rc.bottom + 4 + h > innerHeight ? rc.top - h - 4 : rc.bottom + 4, left: Math.max(8, rc.right - 190) });
          setOpen(true);
        }}><I.dots /></button> : null}
      {open && pos ? createPortal(
        <div ref={menu} className="rmenu show" role="menu" style={{ top: pos.top, left: pos.left, minWidth: 190 }}>
          {inMenu.map((it) => <button key={it.label} type="button" role="menuitem" className={it.danger ? "danger" : ""} onClick={it.run}>{it.label}</button>)}
        </div>, document.body) : null}
      {dlg && dlg !== "admin" && dlg !== "cancel" ? (
        <Modal open onClose={close} title={TITLES[dlg]}><RequestForm rules={rules} kind={dlg} day={day} employeeId={employeeId} who={who} onClose={close} /></Modal>
      ) : null}
      {dlg === "admin" ? <Modal open onClose={close} title="Regularize attendance"><AdminRegForm day={day} employeeId={employeeId} who={who} onClose={close} /></Modal> : null}
      {dlg === "cancel" && day.leave ? <CancelLeaveDialog open leaveId={day.leave.id} label={`${day.leave.type} · ${fD(day.date)}`} sub={day.leave.status === "pending" ? "The request will be withdrawn." : "The dates will be cleared from attendance and the balance restored."} onClose={close} /> : null}
    </>
  );
}
