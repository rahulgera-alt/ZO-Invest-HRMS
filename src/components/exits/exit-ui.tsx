"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import {
  addExitTask, cancelExit, deleteExitTemplate, initiateExit, reassignReportees, resign, reviewExit, saveExitSettings, saveExitTemplate,
  sendExitReminders, setFnf, submitExitSurvey, updateExitDetails, updateExitTask, withdrawResignation,
} from "@/app/actions/exits";
import { OWNER, SURVEY, type ExitSettings } from "@/lib/exit-rules";
import { fD } from "@/lib/fmt";
import { toast } from "@/components/toast";
import { I } from "@/components/icons";
import { Modal } from "@/components/time/modal";
import { Check } from "@/components/time/policy-editor";
import { Bin, Pencil } from "@/components/time/policy-ui";

type Res = { ok?: string; error?: string; id?: number };
function useRun() {
  const [busy, start] = useTransition();
  const run = (fn: () => Promise<Res>, after?: (r: Res) => void) => start(async () => {
    try {
      const r = await fn();
      toast(r.error ?? r.ok ?? "Done", r.error ? "err" : "ok");
      if (!r.error) after?.(r);
    } catch { toast("Something went wrong. Try again.", "err"); }
  });
  return [busy, run] as const;
}
const Foot = ({ onClose, busy, label, go, danger, off }: { onClose: () => void; busy: boolean; label: string; go: () => void; danger?: boolean; off?: boolean }) => (
  <div className="drawer-f"><button type="button" className="btn out" onClick={onClose}>Cancel</button>
    <button type="button" className={`btn ${danger ? "danger" : "pri"}`} disabled={busy || off} onClick={go}>{busy ? "Saving…" : label}</button></div>
);

/* ───────── Profile ⋮ menu ───────── */

export type ResignInfo = { reasons: string[]; policyLwd: string; noticeDays: number; allowEarly: boolean };
export type InitiateInfo = { people: { id: number; name: string }[]; resignationReasons: string[]; terminationReasons: string[]; presetId?: number };

/** The ⋮ on a profile: Resign from job (your own), Initiate exit (HR / manager, someone else's). */
/** preview: you are previewing this person; the form opens so you see their view, but nothing can be submitted. */
export function ProfileMenu({ resignInfo, initiate, extra, preview }: { resignInfo?: ResignInfo | null; initiate?: InitiateInfo | null; extra?: { label: string; href: string }[]; preview?: string | null }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [dlg, setDlg] = useState<"resign" | "exit" | null>(null);
  const router = useRouter();
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(false); };
    setTimeout(() => document.addEventListener("click", h));
    return () => document.removeEventListener("click", h);
  }, [open]);
  const items = [
    ...(extra ?? []).map((x) => ({ label: x.label, run: () => router.push(x.href), danger: false })),
    ...(resignInfo ? [{ label: "Resign from job", run: () => setDlg("resign"), danger: true }] : []),
    ...(initiate ? [{ label: "Initiate exit", run: () => setDlg("exit"), danger: true }] : []),
  ];
  if (!items.length) return null;
  return (
    <>
      <button type="button" className={`kebab ph-kebab ${open ? "on" : ""}`} aria-label="More actions" aria-haspopup="menu" aria-expanded={open}
        onClick={(e) => { const rc = e.currentTarget.getBoundingClientRect(); setPos({ top: rc.bottom + 4, left: Math.max(8, rc.right - 200) }); setOpen(!open); }}><I.dots /></button>
      {open && pos ? createPortal(
        <div ref={menu} className="rmenu show" role="menu" style={{ top: pos.top, left: pos.left, minWidth: 200, position: "fixed" }}>
          {items.map((it) => <button key={it.label} type="button" role="menuitem" className={it.danger ? "danger" : ""} onClick={() => { setOpen(false); it.run(); }}>{it.label}</button>)}
        </div>, document.body) : null}
      {dlg === "resign" && resignInfo ? <ResignForm info={resignInfo} preview={preview} onClose={() => setDlg(null)} /> : null}
      {dlg === "exit" && initiate ? <InitiateForm info={initiate} onClose={() => setDlg(null)} /> : null}
    </>
  );
}

function ResignForm({ info, onClose, preview }: { info: ResignInfo; onClose: () => void; preview?: string | null }) {
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [lwd, setLwd] = useState(info.policyLwd);
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <Modal open onClose={onClose} title="Resign from job">
      <div className="modal-b regf">
        {preview ? <div className="ex-banner"><span>You are previewing <b>{preview}</b>. This is what they see; only {preview} can submit a resignation from their own sign-in.</span></div> : null}
        <div className="cur">Your notice period is <b>{info.noticeDays} days</b>. As per that, your last working day is <b>{fD(info.policyLwd)}</b>. Your manager and HR review the request before it is final.</div>
        <div><label htmlFor="rs-r">Reason for leaving <span className="req">*</span></label>
          <select className="inp" id="rs-r" value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Select a reason</option>{info.reasons.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div><label htmlFor="rs-l">Preferred last working day</label>
          <input className="inp" type="date" id="rs-l" value={lwd} max={info.policyLwd} disabled={!info.allowEarly} onChange={(e) => setLwd(e.target.value)} />
          {info.allowEarly ? <small className="muted">Pick an earlier day if you&apos;d like to leave before your notice period ends. It needs approval.</small> : null}</div>
        <div><label htmlFor="rs-c">Comments <span className="req">*</span></label>
          <textarea className="inp" id="rs-c" maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Share a note with your manager" /></div>
      </div>
      <Foot onClose={onClose} busy={busy} label="Submit resignation" danger off={!!preview || !reason || comment.trim().length < 3}
        go={() => run(() => resign({ reason, comment, preferredLwd: lwd === info.policyLwd ? "" : lwd }), () => { onClose(); router.refresh(); })} />
    </Modal>
  );
}

export function InitiateExitButton({ info, label = "Initiate exit" }: { info: InitiateInfo; label?: string }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="btn pri" onClick={() => setOpen(true)}>{label}</button>{open ? <InitiateForm info={info} onClose={() => setOpen(false)} /> : null}</>;
}

function InitiateForm({ info, onClose }: { info: InitiateInfo; onClose: () => void }) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [a, setA] = useState({ employeeId: info.presetId ?? 0, type: "resignation" as "resignation" | "termination", reason: "", comment: "", noticeDate: today, lastWorkingDay: "" });
  const [busy, run] = useRun();
  const router = useRouter();
  const reasons = a.type === "termination" ? info.terminationReasons : info.resignationReasons;
  return (
    <Modal open onClose={onClose} title="Initiate exit">
      <div className="modal-b regf">
        {info.presetId ? null : <div><label htmlFor="ie-e">Employee <span className="req">*</span></label>
          <select className="inp" id="ie-e" value={a.employeeId || ""} onChange={(e) => setA({ ...a, employeeId: Number(e.target.value) })}><option value="">Select employee</option>{info.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
        <div><label>Exit type</label>
          <div className="seg">{(["resignation", "termination"] as const).map((x) => <button key={x} type="button" className={a.type === x ? "on" : ""} onClick={() => setA({ ...a, type: x, reason: "" })}>{x === "resignation" ? "Resignation" : "Termination"}</button>)}</div></div>
        <div><label htmlFor="ie-r">Reason <span className="req">*</span></label>
          <select className="inp" id="ie-r" value={a.reason} onChange={(e) => setA({ ...a, reason: e.target.value })}><option value="">Select a reason</option>{reasons.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div className="row2">
          <div><label htmlFor="ie-n">{a.type === "termination" ? "Termination" : "Resignation"} date <span className="req">*</span></label><input className="inp" type="date" id="ie-n" value={a.noticeDate} onChange={(e) => setA({ ...a, noticeDate: e.target.value })} /></div>
          <div><label htmlFor="ie-l">Last working day</label><input className="inp" type="date" id="ie-l" value={a.lastWorkingDay} min={a.noticeDate} onChange={(e) => setA({ ...a, lastWorkingDay: e.target.value })} /><small className="muted">Leave empty to use the notice period.</small></div>
        </div>
        <div><label htmlFor="ie-c">Comments</label><textarea className="inp" id="ie-c" maxLength={2000} value={a.comment} onChange={(e) => setA({ ...a, comment: e.target.value })} /></div>
      </div>
      <Foot onClose={onClose} busy={busy} label="Initiate exit" off={!a.employeeId || !a.reason} go={() => run(() => initiateExit(a), (r) => { onClose(); if (r.id) router.push(`/org/exits/${r.id}`); else router.refresh(); })} />
    </Modal>
  );
}

/* ───────── Review ───────── */

export type ReviewExit = { id: number; name: string; type: string; reason: string; comment: string | null; noticeDate: string; policyLwd: string; preferredLwd: string | null; lastWorkingDay: string; surveyRequired: boolean };
export type Tpl = { id: number; title: string; owner: "employee" | "manager" | "hr"; daysBefore: number };

/** Take exit action: accept (with last day, rehire, survey, tasks) or retain (with a note). */
export function ExitReviewButton({ x, templates, final, admin, label = "Take exit action" }: { x: ReviewExit; templates: Tpl[]; final?: boolean; admin: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<"accept" | "retain">("accept");
  const [lwd, setLwd] = useState(x.preferredLwd ?? x.lastWorkingDay);
  const [rehire, setRehire] = useState<"yes" | "no" | "undecided">("undecided");
  const [survey, setSurvey] = useState(x.surveyRequired);
  const [tpl, setTpl] = useState<number[]>(templates.map((t) => t.id));
  const [note, setNote] = useState("");
  const [busy, run] = useRun();
  const router = useRouter();
  const close = () => { setOpen(false); setNote(""); };
  return (
    <>
      <button type="button" className="btn pri" onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={close} title="Take exit action" sub={`${x.name} · ${x.type === "resignation" ? "Resignation" : "Termination"}`} wide>
        <div className="modal-b regf">
          <div className="cur">Reason: <b>{x.reason}</b>{x.comment ? <> · “{x.comment}”</> : null}<br />Notice date {fD(x.noticeDate)} · As per notice period {fD(x.policyLwd)}{x.preferredLwd ? <> · Asked for <b>{fD(x.preferredLwd)}</b></> : null}</div>
          <div className="ex-choice">
            <label className={d === "accept" ? "on" : ""}><input type="radio" checked={d === "accept"} onChange={() => setD("accept")} /> Yes, accept the {x.type}</label>
            <label className={d === "retain" ? "on" : ""}><input type="radio" checked={d === "retain"} onChange={() => setD("retain")} /> No, we are retaining the employee</label>
          </div>
          {d === "accept" && admin ? (
            <>
              <div className="row2">
                <div><label htmlFor="ex-l">Last working day</label><input className="inp" type="date" id="ex-l" value={lwd} min={x.noticeDate} onChange={(e) => setLwd(e.target.value)} /></div>
                <div><label htmlFor="ex-h">Eligible for rehire</label><select className="inp" id="ex-h" value={rehire} onChange={(e) => setRehire(e.target.value as typeof rehire)}><option value="undecided">Not decided</option><option value="yes">Yes</option><option value="no">No</option></select></div>
              </div>
              <Check on={survey} set={setSurvey} title="Ask the employee to fill the exit survey" />
              <div><label>Exit tasks to assign</label>
                <div className="ex-tpl">{templates.map((t) => (
                  <label key={t.id}><input type="checkbox" checked={tpl.includes(t.id)} onChange={(e) => setTpl(e.target.checked ? [...tpl, t.id] : tpl.filter((i) => i !== t.id))} />
                    <span>{t.title}<small>{OWNER[t.owner]} · {t.daysBefore ? `${t.daysBefore} day${t.daysBefore === 1 ? "" : "s"} before the last day` : "on the last day"}</small></span></label>
                ))}{!templates.length ? <span className="muted">No task templates yet. Add them under Org → Exits → Task templates.</span> : null}</div></div>
            </>
          ) : d === "accept" ? <div className="muted" style={{ fontSize: 12 }}>{final ? "" : "Once you accept, HR completes the review and sets the last working day."}</div> : null}
          <div><label htmlFor="ex-n">{d === "retain" ? <>Notes from the discussion with the employee <span className="req">*</span></> : "Comment"}</label>
            <textarea className="inp" id="ex-n" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </div>
        <Foot onClose={close} busy={busy} label={d === "accept" ? "Accept" : "Retain employee"} off={d === "retain" && note.trim().length < 3}
          go={() => run(() => reviewExit({ exitId: x.id, decision: d, note, final: !!final, ...(admin ? { lastWorkingDay: lwd, rehire, survey, templates: tpl } : {}) }), () => { close(); router.refresh(); })} />
      </Modal>
    </>
  );
}

/* ───────── Tasks ───────── */

export function TaskStatus({ id, status, compact }: { id: number; status: "not_started" | "in_progress" | "done"; compact?: boolean }) {
  const [busy, run] = useRun();
  const router = useRouter();
  const set = (s: typeof status) => run(() => updateExitTask({ taskId: id, status: s }), () => router.refresh());
  if (status === "done") return <button type="button" className={`btn out ${compact ? "sm" : ""}`} disabled={busy} onClick={() => set("in_progress")}>Reopen</button>;
  return (
    <div className="acts">
      {status === "not_started" ? <button type="button" className={`btn out ${compact ? "sm" : ""}`} disabled={busy} onClick={() => set("in_progress")}>Start</button> : null}
      <button type="button" className={`btn ok ${compact ? "sm" : ""}`} disabled={busy} onClick={() => set("done")}>Mark done</button>
    </div>
  );
}

export function AddTaskButton({ exitId, lwd }: { exitId: number; lwd: string }) {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState({ title: "", owner: "hr" as "employee" | "manager" | "hr", dueDate: lwd });
  const [busy, run] = useRun();
  const router = useRouter();
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" className="btn out sm" onClick={() => setOpen(true)}>+ Add task</button>
      <Modal open={open} onClose={close} title="Add exit task">
        <div className="modal-b regf">
          <div><label htmlFor="at-t">Task <span className="req">*</span></label><input className="inp" id="at-t" maxLength={120} value={a.title} onChange={(e) => setA({ ...a, title: e.target.value })} /></div>
          <div className="row2">
            <div><label htmlFor="at-o">Owner</label><select className="inp" id="at-o" value={a.owner} onChange={(e) => setA({ ...a, owner: e.target.value as typeof a.owner })}>{Object.entries(OWNER).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div><label htmlFor="at-d">Due</label><input className="inp" type="date" id="at-d" value={a.dueDate} onChange={(e) => setA({ ...a, dueDate: e.target.value })} /></div>
          </div>
        </div>
        <Foot onClose={close} busy={busy} label="Add task" off={a.title.trim().length < 3} go={() => run(() => addExitTask({ exitId, ...a }), () => { close(); setA({ ...a, title: "" }); router.refresh(); })} />
      </Modal>
    </>
  );
}

/* ───────── Employee ───────── */

export function WithdrawButton({ exitId }: { exitId: number }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <>
      <button type="button" className="btn out" onClick={() => setOpen(true)}>Withdraw resignation</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Withdraw resignation">
        <div className="modal-b regf"><div>Your manager and HR will be told that you are staying.</div>
          <div><label htmlFor="wd-n">Comment</label><textarea className="inp" id="wd-n" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} /></div></div>
        <Foot onClose={() => setOpen(false)} busy={busy} label="Withdraw" go={() => run(() => withdrawResignation(exitId, note), () => { setOpen(false); router.refresh(); })} />
      </Modal>
    </>
  );
}

export function SurveyForm({ exitId }: { exitId: number }) {
  const [ans, setAns] = useState<Record<string, string>>({});
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <div className="card-b regf ex-survey">
      {SURVEY.map((q, i) => (
        <div key={q.key}><label htmlFor={`sv-${q.key}`}>{i + 1}. {q.q} {q.kind !== "text" ? <span className="req">*</span> : null}</label>
          {q.kind === "choice" ? <select className="inp" id={`sv-${q.key}`} value={ans[q.key] ?? ""} onChange={(e) => setAns({ ...ans, [q.key]: e.target.value })}><option value="">Select</option>{q.options!.map((o) => <option key={o}>{o}</option>)}</select>
            : q.kind === "rating" ? <div className="seg" id={`sv-${q.key}`} role="radiogroup">{["1", "2", "3", "4", "5"].map((n) => <button key={n} type="button" role="radio" aria-checked={ans[q.key] === n} className={ans[q.key] === n ? "on" : ""} onClick={() => setAns({ ...ans, [q.key]: n })}>{n}</button>)}<span className="muted" style={{ alignSelf: "center", marginLeft: 8, fontSize: 12 }}>1 = poor, 5 = great</span></div>
            : <textarea className="inp" id={`sv-${q.key}`} maxLength={2000} value={ans[q.key] ?? ""} onChange={(e) => setAns({ ...ans, [q.key]: e.target.value })} />}
        </div>
      ))}
      <div><button type="button" className="btn pri" disabled={busy} onClick={() => run(() => submitExitSurvey(exitId, ans), () => router.refresh())}>{busy ? "Sending…" : "Submit survey"}</button></div>
    </div>
  );
}

/* ───────── HR on an exit ───────── */

export function ExitAdminActions({ x, open, people, reportees }: { x: { id: number; lastWorkingDay: string; rehire: "yes" | "no" | "undecided"; status: string; fnfStatus: string; fnfSettledOn: string | null; fnfNote: string | null }; open: boolean; people: { id: number; name: string }[]; reportees: number }) {
  const [dlg, setDlg] = useState<"edit" | "cancel" | "fnf" | "move" | null>(null);
  const [lwd, setLwd] = useState(x.lastWorkingDay);
  const [rehire, setRehire] = useState(x.rehire);
  const [note, setNote] = useState("");
  const [fnfOn, setFnfOn] = useState(x.fnfSettledOn ?? new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  const [mgr, setMgr] = useState(0);
  const [busy, run] = useRun();
  const router = useRouter();
  const close = () => { setDlg(null); setNote(""); };
  const after = () => { close(); router.refresh(); };
  return (
    <div className="acts" style={{ flexWrap: "wrap" }}>
      {open ? <button type="button" className="btn out" onClick={() => setDlg("edit")}>Update details</button> : null}
      {reportees ? <button type="button" className="btn out" onClick={() => setDlg("move")}>Reassign {reportees} reportee{reportees === 1 ? "" : "s"}</button> : null}
      {x.status !== "under_review" ? <button type="button" className="btn out" onClick={() => setDlg("fnf")}>{x.fnfStatus === "settled" ? "Settlement details" : "Process & settle"}</button> : null}
      {open ? <button type="button" className="btn danger" onClick={() => setDlg("cancel")}>Cancel &amp; rejoin</button> : null}
      <Modal open={dlg === "edit"} onClose={close} title="Update exit details">
        <div className="modal-b regf">
          <div className="row2">
            <div><label htmlFor="ed-l">Last working day</label><input className="inp" type="date" id="ed-l" value={lwd} onChange={(e) => setLwd(e.target.value)} /></div>
            <div><label htmlFor="ed-h">Eligible for rehire</label><select className="inp" id="ed-h" value={rehire} onChange={(e) => setRehire(e.target.value as typeof rehire)}><option value="undecided">Not decided</option><option value="yes">Yes</option><option value="no">No</option></select></div>
          </div>
          <div><label htmlFor="ed-n">Comment (sent to the employee and manager if the date changes)</label><textarea className="inp" id="ed-n" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </div>
        <Foot onClose={close} busy={busy} label="Save" go={() => run(() => updateExitDetails({ exitId: x.id, lastWorkingDay: lwd, rehire, note }), after)} />
      </Modal>
      <Modal open={dlg === "cancel"} onClose={close} title="Cancel exit and rejoin">
        <div className="modal-b regf"><div>The employee goes back to their earlier status and open exit tasks close. The exit moves to Reverted exits.</div>
          <div><label htmlFor="cx-n">Reason <span className="req">*</span></label><textarea className="inp" id="cx-n" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></div></div>
        <Foot onClose={close} busy={busy} label="Cancel exit" danger off={note.trim().length < 3} go={() => run(() => cancelExit(x.id, note), after)} />
      </Modal>
      <Modal open={dlg === "fnf"} onClose={close} title="Full and final settlement">
        <div className="modal-b regf">
          <div className="cur">Payroll isn&apos;t in the HRMS yet, so pay the settlement as usual and record it here. Under the Labour Codes it is due within 2 working days of the last working day.</div>
          <div><label htmlFor="ff-d">Settled on</label><input className="inp" type="date" id="ff-d" value={fnfOn} onChange={(e) => setFnfOn(e.target.value)} /></div>
          <div><label htmlFor="ff-n">Note (amount, payslip or reference)</label><textarea className="inp" id="ff-n" maxLength={1000} value={note || x.fnfNote || ""} onChange={(e) => setNote(e.target.value)} /></div>
        </div>
        <div className="drawer-f">
          {x.fnfStatus === "settled" ? <button type="button" className="btn out" disabled={busy} onClick={() => run(() => setFnf({ exitId: x.id, settled: false, note }), after)}>Mark pending</button> : <button type="button" className="btn out" onClick={close}>Cancel</button>}
          <button type="button" className="btn pri" disabled={busy} onClick={() => run(() => setFnf({ exitId: x.id, settled: true, on: fnfOn, note: note || x.fnfNote || "" }), after)}>Mark settled</button>
        </div>
      </Modal>
      <Modal open={dlg === "move"} onClose={close} title="Reassign reportees">
        <div className="modal-b regf"><div>Move everyone who reports to this person, with their pending approvals, to a new manager.</div>
          <div><label htmlFor="mv-m">New reporting manager</label><select className="inp" id="mv-m" value={mgr || ""} onChange={(e) => setMgr(Number(e.target.value))}><option value="">Select</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div></div>
        <Foot onClose={close} busy={busy} label="Reassign" off={!mgr} go={() => run(() => reassignReportees(x.id, mgr), after)} />
      </Modal>
    </div>
  );
}

/** Select all + Send reminder above the Exit process table. Rows carry <input name="exitSel" value=id>. */
export function RemindBar({ count }: { count: number }) {
  const [busy, run] = useRun();
  const all = (on: boolean) => document.querySelectorAll<HTMLInputElement>("input[name=exitSel]").forEach((c) => { c.checked = on; });
  return (
    <div className="ex-bar">
      <label><input type="checkbox" disabled={!count} onChange={(e) => all(e.target.checked)} /> Select all</label>
      <button type="button" className="btn out sm" disabled={busy || !count} onClick={() => {
        const ids = [...document.querySelectorAll<HTMLInputElement>("input[name=exitSel]:checked")].map((c) => Number(c.value));
        run(() => sendExitReminders(ids));
      }}>Send reminder</button>
    </div>
  );
}

/* ───────── Settings ───────── */

export function ExitSettingsForm({ s }: { s: ExitSettings }) {
  const [c, setC] = useState(s);
  const [busy, run] = useRun();
  const set = <K extends keyof ExitSettings>(k: K, v: ExitSettings[K]) => setC({ ...c, [k]: v });
  const list = (k: "resignationReasons" | "terminationReasons", label: string) => (
    <div><label htmlFor={`es-${k}`}>{label} <small className="muted">One per line</small></label>
      <textarea className="inp" id={`es-${k}`} rows={6} value={c[k].join("\n")} onChange={(e) => set(k, e.target.value.split("\n").map((x) => x.trimStart()).filter((x, i, a) => x || i === a.length - 1))} /></div>
  );
  return (
    <div className="card card-b regf ex-set">
      <h3>Resignation</h3>
      <Check on={c.allowResign} set={(v) => set("allowResign", v)} title="Employees can resign from their profile" />
      <Check on={c.allowWithdraw} set={(v) => set("allowWithdraw", v)} title="Employees can withdraw a resignation while it is under review" />
      <Check on={c.allowEarlyLwd} set={(v) => set("allowEarlyLwd", v)} title="Employees can ask for an earlier last working day" />
      <Check on={c.showStatus} set={(v) => set("showStatus", v)} title="Show the approval status to the employee" />
      <div className="row2">
        <div><label htmlFor="es-rv">Review type</label><select className="inp" id="es-rv" value={c.review} onChange={(e) => set("review", e.target.value as ExitSettings["review"])}>
          <option value="approval">Approval: reviewers accept or retain</option><option value="acknowledgement">Acknowledgement: reviewers are told, it goes ahead</option></select></div>
        <div><label htmlFor="es-ap">Approvers, in order</label><select className="inp" id="es-ap" value={c.approvers.join(",")} onChange={(e) => set("approvers", e.target.value.split(",") as ExitSettings["approvers"])}>
          <option value="manager,hr">Reporting manager, then HR</option><option value="manager">Reporting manager only</option><option value="hr">HR only</option></select></div>
      </div>
      {list("resignationReasons", "Resignation reasons")}
      <h3>Termination</h3>
      <Check on={c.terminationApproval} set={(v) => set("terminationApproval", v)} title="A manager's termination request needs HR review" />
      {list("terminationReasons", "Termination reasons")}
      <h3>Notice period</h3>
      <div className="row2">{(["full_time", "intern", "contract", "consultant"] as const).map((k) => (
        <div key={k}><label htmlFor={`es-n-${k}`}>{({ full_time: "Full time", intern: "Intern", contract: "Contract", consultant: "Consultant" })[k]} (days)</label>
          <input className="inp" type="number" min={0} max={180} id={`es-n-${k}`} value={c.noticeDays[k]} onChange={(e) => set("noticeDays", { ...c.noticeDays, [k]: Number(e.target.value) })} /></div>
      ))}</div>
      <Check on={c.countNoticeDay} set={(v) => set("countNoticeDay", v)} title="Count the resignation date as day one of the notice period" />
      <div><label htmlFor="es-off">If the last working day is a weekly off or holiday</label><select className="inp" id="es-off" value={c.lwdOnOff} onChange={(e) => set("lwdOnOff", e.target.value as ExitSettings["lwdOnOff"])}>
        <option value="before">Move it to the working day before</option><option value="after">Move it to the next working day</option><option value="keep">Keep it</option></select></div>
      <Check on={c.surveyDefault} set={(v) => set("surveyDefault", v)} title="Send the exit survey by default" />
      <div><button type="button" className="btn pri" disabled={busy} onClick={() => run(() => saveExitSettings({ ...c, resignationReasons: c.resignationReasons.filter(Boolean), terminationReasons: c.terminationReasons.filter(Boolean) }))}>{busy ? "Saving…" : "Save settings"}</button></div>
    </div>
  );
}

type TplRow = Tpl & { description: string | null; active: boolean };
export function TemplateTools({ row }: { row?: TplRow }) {
  const [open, setOpen] = useState(false);
  const [del, setDel] = useState(false);
  const [a, setA] = useState({ title: row?.title ?? "", description: row?.description ?? "", owner: row?.owner ?? ("hr" as Tpl["owner"]), daysBefore: row?.daysBefore ?? 0, active: row?.active ?? true });
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <>
      {row ? <div className="acts">
        <button type="button" className="iconbtn" aria-label={`Edit ${row.title}`} data-tip="Edit" onClick={() => setOpen(true)}><Pencil /></button>
        <button type="button" className="iconbtn" aria-label={`Delete ${row.title}`} data-tip="Delete" onClick={() => setDel(true)}><Bin /></button></div>
        : <button type="button" className="btn pri" onClick={() => setOpen(true)}>+ Add task</button>}
      <Modal open={open} onClose={() => setOpen(false)} title={row ? "Edit exit task" : "Add exit task"}>
        <div className="modal-b regf">
          <div><label htmlFor="tp-t">Task name <span className="req">*</span></label><input className="inp" id="tp-t" maxLength={120} value={a.title} onChange={(e) => setA({ ...a, title: e.target.value })} /></div>
          <div><label htmlFor="tp-d">Description</label><textarea className="inp" id="tp-d" maxLength={500} value={a.description} onChange={(e) => setA({ ...a, description: e.target.value })} /></div>
          <div className="row2">
            <div><label htmlFor="tp-o">Owner</label><select className="inp" id="tp-o" value={a.owner} onChange={(e) => setA({ ...a, owner: e.target.value as Tpl["owner"] })}>{Object.entries(OWNER).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div><label htmlFor="tp-b">Due (days before the last day)</label><input className="inp" type="number" min={0} max={90} id="tp-b" value={a.daysBefore} onChange={(e) => setA({ ...a, daysBefore: Number(e.target.value) })} /></div>
          </div>
          <Check on={a.active} set={(v) => setA({ ...a, active: v })} title="Active: assign it on new exits" />
        </div>
        <Foot onClose={() => setOpen(false)} busy={busy} label="Save" off={a.title.trim().length < 3} go={() => run(() => saveExitTemplate({ id: row?.id ?? null, ...a }), () => { setOpen(false); router.refresh(); })} />
      </Modal>
      <Modal open={del} onClose={() => setDel(false)} title="Delete exit task">
        <div className="modal-b">Delete <b>{row?.title}</b>? Tasks already assigned on exits stay.</div>
        <Foot onClose={() => setDel(false)} busy={busy} label="Delete" danger go={() => run(() => deleteExitTemplate(row!.id), () => { setDel(false); router.refresh(); })} />
      </Modal>
    </>
  );
}
