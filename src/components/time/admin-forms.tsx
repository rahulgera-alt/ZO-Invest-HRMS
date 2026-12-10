"use client";
import { useActionState, useTransition } from "react";
import { saveAttendanceSettings, addHoliday, deleteHoliday, updateLeaveType, addLeaveAdjustment, type AdminState } from "@/app/actions/time-admin";
import type { AttendanceSettings } from "@/lib/settings-defaults";
import { DOW } from "@/lib/dates";

function Note({ s }: { s: AdminState }) {
  if (s?.error) return <span className="small" style={{ color: "var(--bad)" }} role="alert">{s.error}</span>;
  if (s?.ok) return <span className="small" style={{ color: "var(--ok)" }} role="status">{s.ok}</span>;
  return null;
}

export function SettingsForm({ s }: { s: AttendanceSettings }) {
  const [state, action, pending] = useActionState(saveAttendanceSettings, undefined);
  return (
    <form action={action} style={{ display: "grid", gap: 14 }}>
      <div className="form-grid">
        <div className="field"><label htmlFor="st-s">Shift start</label><input id="st-s" type="time" name="shiftStart" defaultValue={s.shiftStart.slice(0, 5)} required /></div>
        <div className="field"><label htmlFor="st-e">Shift end</label><input id="st-e" type="time" name="shiftEnd" defaultValue={s.shiftEnd.slice(0, 5)} required /></div>
        <div className="field"><label htmlFor="st-g">Grace (minutes before marked late)</label><input id="st-g" type="number" name="graceMinutes" min={0} max={120} defaultValue={s.graceMinutes} /></div>
        <div className="field"><label htmlFor="st-b">Break (minutes, shown on Timings)</label><input id="st-b" type="number" name="breakMinutes" min={0} max={240} defaultValue={s.breakMinutes} /></div>
        <div className="field"><label htmlFor="st-c">Comp-off expires after (days)</label><input id="st-c" type="number" name="compOffExpiryDays" min={7} max={365} defaultValue={s.compOffExpiryDays} /></div>
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="small muted" style={{ marginBottom: 6 }}>Weekly offs</legend>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          {DOW.map((d, i) => <label key={d} className="small"><input type="checkbox" name="weeklyOffs" value={i} defaultChecked={s.weeklyOffs.includes(i)} /> {d}</label>)}
        </div>
      </fieldset>
      <label className="small"><input type="checkbox" name="webClockIn" defaultChecked={s.webClockIn} /> Allow web clock-in / clock-out (in addition to the COSEC device)</label>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button className="btn pri" disabled={pending}>{pending ? "Saving…" : "Save settings"}</button><Note s={state} />
      </div>
    </form>
  );
}

export function HolidayForm() {
  const [state, action, pending] = useActionState(addHoliday, undefined);
  return (
    <form action={action} style={{ display: "grid", gap: 6 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <div className="field"><input type="date" name="date" required aria-label="Holiday date" /></div>
        <div className="field" style={{ flex: 1, minWidth: 160 }}><input name="name" placeholder="Holiday name" required minLength={2} aria-label="Holiday name" /></div>
        <button className="btn out" disabled={pending}>{pending ? "Adding…" : "Add"}</button>
      </div>
      <Note s={state} />
    </form>
  );
}

export function DeleteHoliday({ id, name }: { id: number; name: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn-cx" disabled={pending} aria-label={`Remove ${name}`} title="Remove"
      onClick={() => { if (confirm(`Remove the holiday "${name}"? Leave already applied keeps its day count.`)) start(async () => { const fd = new FormData(); fd.set("id", String(id)); await deleteHoliday(fd); }); }}>
      ✕
    </button>
  );
}

export function LeaveTypeForm({ ty }: { ty: { id: number; name: string; code: string; accrual: string; quota: string; requiresApproval: number; active: number; sandwich: number; allowNegative: number } }) {
  const [state, action, pending] = useActionState(updateLeaveType, undefined);
  const quotaLabel = ty.accrual === "monthly_upfront" ? "Days / month" : ty.accrual === "annual_fixed" ? "Days / year" : "Quota";
  return (
    <form action={action} style={{ display: "flex", gap: 14, alignItems: "flex-end", flexWrap: "wrap", padding: "12px 0", borderBottom: "1px solid var(--line2)" }}>
      <input type="hidden" name="id" value={ty.id} />
      <div style={{ minWidth: 160 }}><b>{ty.name}</b> <span className="pill neutral">{ty.code}</span><div className="muted small">{ty.accrual.replace("_", " ")}</div></div>
      {ty.accrual === "monthly_upfront" || ty.accrual === "annual_fixed" ? (
        <div className="field" style={{ width: 110 }}><label htmlFor={`q-${ty.id}`}>{quotaLabel}</label><input id={`q-${ty.id}`} type="number" step="0.25" min={0} name="quota" defaultValue={ty.quota} /></div>
      ) : <input type="hidden" name="quota" value={ty.quota} />}
      <label className="small"><input type="checkbox" name="active" defaultChecked={!!ty.active} /> Active</label>
      <label className="small" title="Off = leave is recorded straight away (current practice). On = goes to the manager's Inbox for approval."><input type="checkbox" name="requiresApproval" defaultChecked={!!ty.requiresApproval} /> Needs approval</label>
      <label className="small" title="Count weekly offs and holidays inside the leave range"><input type="checkbox" name="sandwich" defaultChecked={!!ty.sandwich} /> Sandwich rule</label>
      <label className="small"><input type="checkbox" name="allowNegative" defaultChecked={!!ty.allowNegative} /> Allow negative balance</label>
      <button className="btn out sm" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      <Note s={state} />
    </form>
  );
}

export function AdjustForm({ people, types }: { people: { id: number; name: string }[]; types: { id: number; name: string }[] }) {
  const [state, action, pending] = useActionState(addLeaveAdjustment, undefined);
  return (
    <form action={action} style={{ display: "grid", gap: 10 }}>
      <div className="form-grid">
        <div className="field"><label htmlFor="adj-e">Employee</label><select id="adj-e" name="employeeId" required defaultValue=""><option value="" disabled>Pick…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="field"><label htmlFor="adj-t">Leave type</label><select id="adj-t" name="leaveTypeId" required defaultValue=""><option value="" disabled>Pick…</option>{types.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="field"><label htmlFor="adj-d">Days (+ credit / − debit)</label><input id="adj-d" type="number" step="0.5" name="days" required /></div>
        <div className="field"><label htmlFor="adj-r">Reason</label><input id="adj-r" name="reason" required minLength={3} placeholder="e.g. Carry forward from 2025" /></div>
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}><button className="btn out" disabled={pending}>{pending ? "Saving…" : "Add adjustment"}</button><Note s={state} /></div>
    </form>
  );
}
