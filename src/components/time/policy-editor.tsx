"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { savePolicy } from "@/app/actions/time-policy";
import { DEFAULT_POLICY, type Per, type PolicyConfig, type WorkRule } from "@/lib/policy-config";
import { toast } from "@/components/toast";

export type PolicyDraft = { id: number | null; name: string; description: string; config: PolicyConfig };
const STEPS = ["Basic information", "Bio-metric & web clock-in", "Remote punches", "WFH / On duty", "Regularization"];
const WEEK = [["Mon", 1], ["Tue", 2], ["Wed", 3], ["Thu", 4], ["Fri", 5], ["Sat", 6], ["Sun", 0]] as const;

export function Check({ on, set, title, hint, children }: { on: boolean; set: (v: boolean) => void; title: React.ReactNode; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="tp-ck">
      <label><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span>{title}{hint ? <small>{hint}</small> : null}</span></label>
      {on && children ? <div className="tp-sub">{children}</div> : null}
    </div>
  );
}
function YesNo({ q, on, set, children }: { q: string; on: boolean; set: (v: boolean) => void; children?: React.ReactNode }) {
  return (
    <fieldset className="tp-yn">
      <legend>{q}</legend>
      <label><input type="radio" checked={!on} onChange={() => set(false)} /> No</label>
      <label><input type="radio" checked={on} onChange={() => set(true)} /> Yes</label>
      {on && children ? <div className="tp-sub">{children}</div> : null}
    </fieldset>
  );
}
export function Num({ v, set, label, max = 366, min = 0 }: { v: number; set: (n: number) => void; label: string; max?: number; min?: number }) {
  return <input className="inp tp-num" type="number" min={min} max={max} step={1} aria-label={label} value={v} onChange={(e) => set(Math.min(max, Math.max(min, Math.trunc(Number(e.target.value)) || 0)))} />;
}
function PerSel({ v, set }: { v: Per; set: (p: Per) => void }) {
  return (
    <select className="inp tp-per" aria-label="Period" value={v} onChange={(e) => set(e.target.value as Per)}>
      <option value="week">Week</option><option value="month">Month</option><option value="quarter">Quarter</option><option value="year">Year</option>
    </select>
  );
}

function Work({ r, set, what }: { r: WorkRule; set: (r: WorkRule) => void; what: string }) {
  const up = (p: Partial<WorkRule>) => set({ ...r, ...p });
  return (
    <Check on={r.allowed} set={(allowed) => up({ allowed })} title={<b>{what}</b>} hint={`Allow employees to request ${what.toLowerCase()}`}>
      <Check on={r.halfDay} set={(halfDay) => up({ halfDay })} title="Allow half-day requests" />
      <Check on={r.attachment} set={(attachment) => up({ attachment })} title="An attachment is required with the request" />
      <Check on={r.clock} set={(clock) => up({ clock })} title="Allow clock-in / clock-out from the browser on the approved day" hint="Useful when web clock-in is off for everyone on this policy" />
      <h5>Limits</h5>
      <Check on={r.maxDays.on} set={(on) => up({ maxDays: { ...r.maxDays, on } })} title="Limit the number of days">
        At most <Num label="Days" v={r.maxDays.n} set={(n) => up({ maxDays: { ...r.maxDays, n } })} /> days in a <PerSel v={r.maxDays.per} set={(per) => up({ maxDays: { ...r.maxDays, per } })} />
      </Check>
      <Check on={r.maxTimes.on} set={(on) => up({ maxTimes: { ...r.maxTimes, on } })} title="Limit the number of requests">
        At most <Num label="Requests" v={r.maxTimes.n} set={(n) => up({ maxTimes: { ...r.maxTimes, n } })} /> requests in a <PerSel v={r.maxTimes.per} set={(per) => up({ maxTimes: { ...r.maxTimes, per } })} />
      </Check>
      <Check on={r.weekdays.on} set={(on) => up({ weekdays: { ...r.weekdays, on } })} title="Allow only on selected days of the week">
        <div className="tp-days">{WEEK.map(([l, d]) => (
          <label key={d}><input type="checkbox" checked={r.weekdays.days.includes(d)}
            onChange={(e) => up({ weekdays: { on: true, days: e.target.checked ? [...r.weekdays.days, d].sort() : r.weekdays.days.filter((x) => x !== d) } })} /> {l}</label>
        ))}</div>
      </Check>
      <h5>Timing</h5>
      <Check on={r.past} set={(past) => up({ past })} title="Allow past-dated requests">
        <Check on={r.pastLimit.on} set={(on) => up({ pastLimit: { ...r.pastLimit, on } })} title="Restrict how far back">
          Up to <Num label="Calendar days back" v={r.pastLimit.n} set={(n) => up({ pastLimit: { ...r.pastLimit, n } })} /> calendar days back
        </Check>
      </Check>
      <Check on={r.notice.on} set={(on) => up({ notice: { ...r.notice, on } })} title="Prior notice is required">
        <Num label="Calendar days notice" max={90} v={r.notice.days} set={(days) => up({ notice: { ...r.notice, days } })} /> calendar days, containing at least <Num label="Working days notice" max={60} v={r.notice.workDays} set={(workDays) => up({ notice: { ...r.notice, workDays } })} /> working days
      </Check>
      <h5>Approval</h5>
      <Check on={r.approvalOver.on} set={(on) => up({ approvalOver: { ...r.approvalOver, on } })} title="Needs approval only beyond a number of requests"
        hint="Off: every request goes to the manager. On: requests within the number are approved automatically.">
        Approval needed when requests exceed <Num label="Requests without approval" v={r.approvalOver.n} set={(n) => up({ approvalOver: { ...r.approvalOver, n } })} /> in a <PerSel v={r.approvalOver.per} set={(per) => up({ approvalOver: { ...r.approvalOver, per } })} />
      </Check>
    </Check>
  );
}

/** Full-screen 5-step editor, as in Keka. */
export function PolicyEditor({ draft, onClose }: { draft: PolicyDraft; onClose: () => void }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(draft.name);
  const [description, setDescription] = useState(draft.description);
  const [c, setC] = useState(draft.config);
  const [dirty, setDirty] = useState(false);
  const [err, setErr] = useState("");
  const [busy, start] = useTransition();
  const up = (p: Partial<PolicyConfig>) => { setDirty(true); setC((x) => ({ ...x, ...p })); };
  const last = step === STEPS.length - 1;
  const close = () => { if (!dirty || window.confirm("Close without saving your changes?")) onClose(); };
  useEffect(() => {
    const o = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = o; };
  }, []);

  const go = (n: number) => {
    if (name.trim().length < 2) { setErr("Give the policy a name."); setStep(0); return; }
    setErr(""); setStep(n);
  };
  const save = () => start(async () => {
    setErr("");
    try {
      const r = await savePolicy({ id: draft.id, name, description, config: c });
      if (r.error) { setErr(r.error); return; }
      toast(r.ok ?? "Policy saved.");
      onClose();
      if (!draft.id && r.id) router.push(`/time/tracking?p=${r.id}`);
    } catch { setErr("Couldn't save the policy. Try again."); }
  });
  const geo = c.remote.geo;
  const remote = (p: Partial<PolicyConfig["remote"]>) => up({ remote: { ...c.remote, ...p } });
  const partial = (p: Partial<PolicyConfig["partial"]>) => up({ partial: { ...c.partial, ...p } });
  const pl = c.partial.limit;

  return createPortal(
    <div className="tp-ed" role="dialog" aria-modal="true" aria-label={draft.id ? "Update time tracking policy" : "Add time tracking policy"}>
      <header>
        <button type="button" className="x" onClick={close} aria-label="Close">×</button>
        <h2>{draft.id ? `Update Time Tracking Policy: ${draft.name}` : "Add Time Tracking Policy"}</h2>
        <div className="tp-ed-b">
          {step ? <button type="button" className="btn out" onClick={() => go(step - 1)}>Back</button> : null}
          {draft.id && !last ? <button type="button" className="btn out" disabled={busy} onClick={save}>Save &amp; Close</button> : null}
          <button type="button" className="btn pri" disabled={busy} onClick={() => (last ? save() : go(step + 1))}>{busy ? "Saving…" : last ? "Save & Close" : "Continue"}</button>
        </div>
      </header>
      <ol className="tp-steps">{STEPS.map((s, i) => (
        <li key={s} className={i === step ? "on" : i < step ? "done" : ""}><button type="button" aria-current={i === step ? "step" : undefined} onClick={() => go(i)}><i>{i < step ? "✓" : i + 1}</i>{s}</button></li>
      ))}</ol>
      <div className="tp-scroll" key={step}><div className="tp-body">
        <div className={`err ${err ? "show" : ""}`} role="alert">{err}</div>
        {step === 0 ? (
          <>
            <h3>Basic information</h3>
            <label className="tp-f">Policy name<input className="inp" value={name} maxLength={80} autoFocus onChange={(e) => { setName(e.target.value); setDirty(true); }} placeholder="e.g. Field team" /></label>
            <label className="tp-f">Description<textarea className="inp" value={description} maxLength={300} onChange={(e) => { setDescription(e.target.value); setDirty(true); }} placeholder="Who this policy is for" /></label>
          </>
        ) : step === 1 ? (
          <>
            <h3>How do employees mark attendance at work?</h3>
            <Check on={c.biometric} set={(biometric) => up({ biometric })} title={<b>Bio-metric device</b>} hint="Punches come in from the COSEC device. If off, device punches are ignored for people on this policy.">
              <YesNo q="If an employee forgets their ID / access card, can they use web clock-in?" on={c.forgotCard} set={(forgotCard) => up({ forgotCard })} />
            </Check>
            <Check on={c.web} set={(web) => up({ web })} title={<b>Website (web clock-in)</b>} hint="Employees clock in and out from the HRMS in a browser" />
          </>
        ) : step === 2 ? (
          <>
            <h3>Can employees clock in remotely?</h3>
            {c.web || (c.biometric && c.forgotCard) ? <p className="tp-note">Web clock-in is on in step 2, so people on this policy get the plain web button with no location. Turn it off there to use remote clock-in instead.</p> : null}
            <Check on={c.remote.allowed} set={(allowed) => remote({ allowed })} title={<b>Remote clock-in from a web browser</b>} hint="Captures the employee's location with every punch">
              <YesNo q="Is a comment required?" on={c.remote.comment} set={(comment) => remote({ comment })} />
              <YesNo q="Is approval required?" on={c.remote.approval} set={(approval) => remote({ approval })}>
                <small className="muted">Only the first remote clock-in of the day needs approval. If it is rejected, that day&apos;s remote punches are removed.</small>
              </YesNo>
              <Check on={geo.on} set={(on) => remote({ geo: { ...geo, on } })} title="Restrict to a location" hint="Clock-in works only within this distance of the point below">
                <div className="tp-geo">
                  <label>Latitude<input className="inp" type="number" step="any" value={geo.lat} onChange={(e) => remote({ geo: { ...geo, lat: Number(e.target.value) } })} /></label>
                  <label>Longitude<input className="inp" type="number" step="any" value={geo.lng} onChange={(e) => remote({ geo: { ...geo, lng: Number(e.target.value) } })} /></label>
                  <label>Within (metres)<input className="inp" type="number" min={50} max={50000} value={geo.radius} onChange={(e) => remote({ geo: { ...geo, radius: Math.trunc(Number(e.target.value)) } })} /></label>
                  <button type="button" className="btn out sm" onClick={() => navigator.geolocation?.getCurrentPosition(
                    (p) => remote({ geo: { ...geo, lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) } }),
                    () => toast("Couldn't get your location.", "err"))}>Use where I am now</button>
                </div>
              </Check>
            </Check>
          </>
        ) : step === 3 ? (
          <>
            <h3>Work from home and on duty</h3>
            <p className="tp-note">Weekly offs and holidays inside a request are skipped automatically and don&apos;t count.</p>
            <Work what="Work from home" r={c.wfh} set={(wfh) => up({ wfh })} />
            <Work what="On duty" r={c.od} set={(od) => up({ od })} />
          </>
        ) : (
          <>
            <h3>Regularization and partial days</h3>
            <YesNo q="Can employees request attendance regularization?" on={c.reg.allowed} set={(allowed) => up({ reg: { ...c.reg, allowed } })}>
              <div>Up to <Num label="Days back" v={c.reg.daysBack} set={(daysBack) => up({ reg: { ...c.reg, daysBack } })} /> calendar days back</div>
              <Check on={c.reg.max.on} set={(on) => up({ reg: { ...c.reg, max: { ...c.reg.max, on } } })} title="Limit the number of requests">
                At most <Num label="Regularizations" v={c.reg.max.n} set={(n) => up({ reg: { ...c.reg, max: { ...c.reg.max, n } } })} /> in a <PerSel v={c.reg.max.per} set={(per) => up({ reg: { ...c.reg, max: { ...c.reg.max, per } } })} />
              </Check>
            </YesNo>
            <h5>Partial work day</h5>
            <Check on={c.partial.late} set={(late) => partial({ late })} title="Late arrival" />
            <Check on={c.partial.early} set={(early) => partial({ early })} title="Early leaving" />
            <Check on={c.partial.mid} set={(mid) => partial({ mid })} title="Intervening time-off" hint="Time away during the day" />
            {c.partial.late || c.partial.early || c.partial.mid ? (
              <Check on={pl.on} set={(on) => partial({ limit: { ...pl, on } })} title="Limit partial days">
                At most <Num label="Partial day limit" min={1} max={5000} v={pl.n} set={(n) => partial({ limit: { ...pl, n } })} />
                <select className="inp tp-per" aria-label="Counted in" value={pl.by} onChange={(e) => partial({ limit: { ...pl, by: e.target.value as "minutes" | "requests" } })}><option value="minutes">total minutes</option><option value="requests">requests</option></select>
                {" "}in a <PerSel v={pl.per} set={(per) => partial({ limit: { ...pl, per } })} />
              </Check>
            ) : null}
          </>
        )}
      </div></div>
    </div>, document.body);
}

export function AddPolicy() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn pri" onClick={() => setOpen(true)}>+ Add Time Tracking Policy</button>
      {open ? <PolicyEditor draft={{ id: null, name: "", description: "", config: DEFAULT_POLICY }} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
