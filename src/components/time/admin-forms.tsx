"use client";
import { useActionState, useTransition } from "react";
import { saveAttendanceSettings, addHoliday, deleteHoliday, type AdminState } from "@/app/actions/time-admin";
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
      <span className="small muted">Web clock-in is now set per policy in Attendance Tracking → Time Tracking Policy.</span>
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
