"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  addCandidate, archiveApplication, bulkArchive, bulkMove, cancelInterview, careerApply, closeRequisition, commentApplication, decideRequisition,
  moveStage, referCandidate, restoreApplication, saveHireSettings, saveJob, saveRequisition, scheduleInterview, setJobState, setTags, setTalentPool, submitScorecard,
} from "@/app/actions/hire";
import { saveBgv } from "@/app/actions/onboarding";
import { ARCHIVED, BGV_LABEL, HIRED, PREBOARDING, RECO, type HireSettings } from "@/lib/hire-rules";
import { toast } from "@/components/toast";
import { Modal } from "@/components/time/modal";

type Res = { ok?: string; error?: string; id?: number };
type Opt = { id: number; name: string };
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
const Foot = ({ onClose, busy, label, go, danger, off }: { onClose: () => void; busy: boolean; label: string; go?: () => void; danger?: boolean; off?: boolean }) => (
  <div className="drawer-f"><button type="button" className="btn out" onClick={onClose}>Cancel</button>
    <button type={go ? "button" : "submit"} className={`btn ${danger ? "danger" : "pri"}`} disabled={busy || off} onClick={go}>{busy ? "Saving…" : label}</button></div>
);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/[,\s₹]/g, "")));
function Sel({ id, label, value, opts, onChange, empty = "Select", req }: { id: string; label: string; value: number | null; opts: Opt[]; onChange: (v: number | null) => void; empty?: string; req?: boolean }) {
  return <div><label htmlFor={id}>{label}{req ? <span className="req"> *</span> : null}</label><select className="inp" id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}><option value="">{empty}</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>;
}

/* ───────── Requisitions ───────── */

export type ReqLookups = { departments: Opt[]; locations: Opt[]; people: Opt[] };

export function RequisitionButton({ lk, me, label = "+ Raise requisition" }: { lk: ReqLookups; me: number; label?: string }) {
  const [open, setOpen] = useState(false);
  const blank = { title: "", departmentId: null as number | null, locationId: (lk.locations[0]?.id ?? null) as number | null, employmentType: "full_time", openings: "1", budgetMin: "", budgetMax: "", dueDate: "", kind: "new" as "new" | "backfill", replacingId: null as number | null, justification: "", hiringManagerId: me as number | null };
  const [a, setA] = useState(blank);
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <>
      <button type="button" className="btn pri" onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Raise a requisition" sub="Approved headcount with openings, budget and a due date. HR approves it, then hiring starts." wide>
        <div className="modal-b regf">
          <div className="row2"><div><label htmlFor="rq-t">Job title <span className="req">*</span></label><input className="inp" id="rq-t" maxLength={120} value={a.title} onChange={(e) => setA({ ...a, title: e.target.value })} autoFocus /></div>
            <div><label htmlFor="rq-o">Openings <span className="req">*</span></label><input className="inp" id="rq-o" type="number" min={1} max={200} value={a.openings} onChange={(e) => setA({ ...a, openings: e.target.value })} /></div></div>
          <div className="row2"><Sel id="rq-d" label="Department" value={a.departmentId} opts={lk.departments} onChange={(v) => setA({ ...a, departmentId: v })} />
            <Sel id="rq-l" label="Location" value={a.locationId} opts={lk.locations} onChange={(v) => setA({ ...a, locationId: v })} /></div>
          <div className="row2"><div><label htmlFor="rq-w">Worker type</label><select className="inp" id="rq-w" value={a.employmentType} onChange={(e) => setA({ ...a, employmentType: e.target.value })}><option value="full_time">Full time</option><option value="intern">Intern</option><option value="contract">Contract</option><option value="consultant">Consultant</option></select></div>
            <Sel id="rq-h" label="Hiring manager" value={a.hiringManagerId} opts={lk.people} onChange={(v) => setA({ ...a, hiringManagerId: v })} /></div>
          <div className="row2"><div><label htmlFor="rq-b1">Budget, annual CTC (min ₹)</label><input className="inp" id="rq-b1" inputMode="numeric" value={a.budgetMin} onChange={(e) => setA({ ...a, budgetMin: e.target.value })} placeholder="e.g. 800000" /></div>
            <div><label htmlFor="rq-b2">Budget, annual CTC (max ₹)</label><input className="inp" id="rq-b2" inputMode="numeric" value={a.budgetMax} onChange={(e) => setA({ ...a, budgetMax: e.target.value })} placeholder="e.g. 1200000" /></div></div>
          <div className="row2"><div><label htmlFor="rq-due">Hiring due date <span className="req">*</span></label><input className="inp" id="rq-due" type="date" min={today()} value={a.dueDate} onChange={(e) => setA({ ...a, dueDate: e.target.value })} /></div>
            <div><label htmlFor="rq-k">Type</label><select className="inp" id="rq-k" value={a.kind} onChange={(e) => setA({ ...a, kind: e.target.value as "new" | "backfill" })}><option value="new">New position</option><option value="backfill">Backfill (replacing someone)</option></select></div></div>
          {a.kind === "backfill" ? <div className="row2"><Sel id="rq-r" label="Replacing" req value={a.replacingId} opts={lk.people} onChange={(v) => setA({ ...a, replacingId: v })} /><div /></div> : null}
          <div><label htmlFor="rq-j">Why is this hire needed? <span className="req">*</span></label><textarea className="inp" id="rq-j" rows={3} maxLength={2000} value={a.justification} onChange={(e) => setA({ ...a, justification: e.target.value })} /></div>
        </div>
        <Foot onClose={() => setOpen(false)} busy={busy} label="Submit requisition" off={!a.title.trim() || !a.dueDate}
          go={() => run(() => saveRequisition({ ...a, openings: Number(a.openings) || 0, budgetMin: num(a.budgetMin), budgetMax: num(a.budgetMax) }), (r) => { setOpen(false); setA(blank); router.push(`/hire/requisitions/${r.id}`); })} />
      </Modal>
    </>
  );
}

export function RequisitionDecision({ id, canClose, pending }: { id: number; canClose: boolean; pending: boolean }) {
  const [mode, setMode] = useState<"approve" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <div className="row-acts">
      {pending ? <><button type="button" className="btn pri" onClick={() => setMode("approve")}>Approve</button><button type="button" className="btn out" onClick={() => setMode("reject")}>Reject</button></> : null}
      {canClose ? <button type="button" className="btn out" disabled={busy} onClick={() => { if (confirm("Close this requisition? No more hiring against it.")) run(() => closeRequisition(id), () => router.refresh()); }}>Close requisition</button> : null}
      <Modal open={!!mode} onClose={() => setMode(null)} title={mode === "approve" ? "Approve requisition" : "Reject requisition"}>
        <div className="modal-b"><label htmlFor="rd-n">{mode === "approve" ? "Note (optional)" : "Why is it rejected?"}</label><textarea className="inp" id="rd-n" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <Foot onClose={() => setMode(null)} busy={busy} label={mode === "approve" ? "Approve" : "Reject"} danger={mode === "reject"} go={() => run(() => decideRequisition(id, mode === "approve", note), () => { setMode(null); router.refresh(); })} />
      </Modal>
    </div>
  );
}

/* ───────── Job form (Job Info + Hiring Setup + Publish Options) ───────── */

export type JobForm = {
  id: number | null; requisitionId: number | null; title: string; departmentId: number | null; locationId: number | null; employmentType: string; openings: number; targetDate: string;
  experience: string; salaryRange: string; description: string; stages: string[]; scorecard: string[]; hiringManagerId: number | null; recruiterId: number | null; team: number[];
  visibility: "online" | "offline" | "confidential"; internal: boolean;
};

function ListEditor({ label, items, onChange, hint, max = 12 }: { label: string; items: string[]; onChange: (x: string[]) => void; hint?: string; max?: number }) {
  const [add, setAdd] = useState("");
  const move = (i: number, d: number) => { const x = [...items]; const j = i + d; if (j < 0 || j >= x.length) return; [x[i], x[j]] = [x[j], x[i]]; onChange(x); };
  return (
    <div className="hr-list">
      <label>{label}</label>{hint ? <p className="muted small">{hint}</p> : null}
      <ol>{items.map((s, i) => (
        <li key={`${s}-${i}`}><span>{s}</span>
          <button type="button" className="iconbtn sm" aria-label={`Move ${s} up`} onClick={() => move(i, -1)} disabled={!i}>↑</button>
          <button type="button" className="iconbtn sm" aria-label={`Move ${s} down`} onClick={() => move(i, 1)} disabled={i === items.length - 1}>↓</button>
          <button type="button" className="iconbtn sm" aria-label={`Remove ${s}`} onClick={() => onChange(items.filter((_, k) => k !== i))}>×</button></li>
      ))}</ol>
      {items.length < max ? <div className="hr-add"><input className="inp" value={add} maxLength={60} placeholder="Add…" aria-label={`Add to ${label}`} onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (add.trim() && !items.includes(add.trim())) { onChange([...items, add.trim()]); setAdd(""); } } }} />
        <button type="button" className="btn out sm" onClick={() => { if (add.trim() && !items.includes(add.trim())) { onChange([...items, add.trim()]); setAdd(""); } }}>Add</button></div> : null}
    </div>
  );
}

export function JobEditor({ value, lk }: { value: JobForm; lk: ReqLookups }) {
  const [a, setA] = useState(value);
  const [busy, run] = useRun();
  const router = useRouter();
  const set = <K extends keyof JobForm>(k: K, v: JobForm[K]) => setA({ ...a, [k]: v });
  return (
    <form className="hr-form" onSubmit={(e) => { e.preventDefault(); run(() => saveJob(a), (r) => router.push(`/hire/jobs/${r.id}`)); }}>
      <section className="card"><div className="card-h"><h3>Job info</h3></div>
        <div className="regf">
          <div className="row2"><div><label htmlFor="jb-t">Job title <span className="req">*</span></label><input className="inp" id="jb-t" maxLength={120} required value={a.title} onChange={(e) => set("title", e.target.value)} /></div>
            <div><label htmlFor="jb-o">Openings <span className="req">*</span></label><input className="inp" id="jb-o" type="number" min={1} max={200} value={a.openings} onChange={(e) => set("openings", Number(e.target.value))} /></div></div>
          <div className="row2"><Sel id="jb-d" label="Department" value={a.departmentId} opts={lk.departments} onChange={(v) => set("departmentId", v)} /><Sel id="jb-l" label="Location" value={a.locationId} opts={lk.locations} onChange={(v) => set("locationId", v)} /></div>
          <div className="row2"><div><label htmlFor="jb-w">Worker type</label><select className="inp" id="jb-w" value={a.employmentType} onChange={(e) => set("employmentType", e.target.value)}><option value="full_time">Full time</option><option value="intern">Intern</option><option value="contract">Contract</option><option value="consultant">Consultant</option></select></div>
            <div><label htmlFor="jb-td">Target hiring date</label><input className="inp" id="jb-td" type="date" value={a.targetDate} onChange={(e) => set("targetDate", e.target.value)} /></div></div>
          <div className="row2"><div><label htmlFor="jb-x">Experience</label><input className="inp" id="jb-x" maxLength={60} placeholder="e.g. 2–4 years" value={a.experience} onChange={(e) => set("experience", e.target.value)} /></div>
            <div><label htmlFor="jb-s">Salary range (internal)</label><input className="inp" id="jb-s" maxLength={60} placeholder="e.g. ₹8–12 LPA" value={a.salaryRange} onChange={(e) => set("salaryRange", e.target.value)} /></div></div>
          <div><label htmlFor="jb-desc">Job description</label><textarea className="inp" id="jb-desc" rows={8} maxLength={10000} value={a.description} onChange={(e) => set("description", e.target.value)} placeholder="About the role, what you'll do, what we're looking for…" /></div>
        </div></section>
      <section className="card"><div className="card-h"><h3>Hiring setup</h3></div>
        <div className="regf">
          <div className="row2"><Sel id="jb-hm" label="Hiring manager" value={a.hiringManagerId} opts={lk.people} onChange={(v) => set("hiringManagerId", v)} /><Sel id="jb-rc" label="Recruiter" value={a.recruiterId} opts={lk.people} onChange={(v) => set("recruiterId", v)} /></div>
          <div><label>Hiring team (can see this job and its candidates)</label>
            <div className="hr-chips">{lk.people.map((p) => <label key={p.id} className={`chip ${a.team.includes(p.id) ? "on" : ""}`}><input type="checkbox" checked={a.team.includes(p.id)} onChange={(e) => set("team", e.target.checked ? [...a.team, p.id] : a.team.filter((x) => x !== p.id))} />{p.name}</label>)}</div></div>
          <div className="row2">
            <ListEditor label="Hiring flow (stages)" items={a.stages} onChange={(x) => set("stages", x)} hint={`Candidates move through these, then ${PREBOARDING} → ${HIRED}. ${ARCHIVED} is the exit at any point.`} />
            <ListEditor label="Scorecard criteria" items={a.scorecard} onChange={(x) => set("scorecard", x)} hint="Interviewers rate each from 1 to 5." />
          </div>
        </div></section>
      <section className="card"><div className="card-h"><h3>Publish options</h3></div>
        <div className="regf">
          <div className="hr-vis">{(["online", "offline", "confidential"] as const).map((x) => (
            <label key={x} className={`card hr-vis-o ${a.visibility === x ? "on" : ""}`}><input type="radio" name="vis" checked={a.visibility === x} onChange={() => set("visibility", x)} />
              <b>{x === "online" ? "Online" : x === "offline" ? "Offline" : "Confidential"}</b>
              <span>{x === "online" ? "Listed on the career page; anyone can apply." : x === "offline" ? "Not on the career page; add candidates yourself." : "Hidden from everyone outside the hiring team (e.g. leadership backfills)."}</span></label>
          ))}</div>
          <label className="chk"><input type="checkbox" checked={a.internal && a.visibility !== "confidential"} disabled={a.visibility === "confidential"} onChange={(e) => set("internal", e.target.checked)} /> Show under Internal jobs so employees can refer people</label>
        </div></section>
      <div className="hr-form-f"><Link href={a.id ? `/hire/jobs/${a.id}` : "/hire/jobs"} className="btn out">Cancel</Link><button type="submit" className="btn pri" disabled={busy || !a.title.trim()}>{busy ? "Saving…" : a.id ? "Save job" : "Create job"}</button></div>
    </form>
  );
}

export function JobStateMenu({ id, status, visibility, priority }: { id: number; status: string; visibility: string; priority: boolean }) {
  const [busy, run] = useRun();
  const router = useRouter();
  const go = (p: Parameters<typeof setJobState>[1]) => run(() => setJobState(id, p), () => router.refresh());
  return (
    <div className="row-acts">
      <select className="inp sm" aria-label="Visibility" value={visibility} disabled={busy} onChange={(e) => go({ visibility: e.target.value as "online" })}><option value="online">Online</option><option value="offline">Offline</option><option value="confidential">Confidential</option></select>
      <select className="inp sm" aria-label="Job status" value={status} disabled={busy || status === "filled"} onChange={(e) => go({ status: e.target.value as "open" })}>{status === "filled" ? <option value="filled">Filled</option> : null}<option value="open">Open</option><option value="on_hold">On hold</option><option value="closed">Closed</option></select>
      <button type="button" className={`btn sm ${priority ? "pri" : "out"}`} disabled={busy} onClick={() => go({ priority: !priority })} aria-pressed={priority}>{priority ? "★ Priority" : "☆ Mark priority"}</button>
    </div>
  );
}

/* ───────── Candidate forms ───────── */

function CandFields({ sources, source, refer }: { sources?: string[]; source?: string; refer?: boolean }) {
  return (
    <>
      <div className="row2"><div><label htmlFor="cd-f">First name <span className="req">*</span></label><input className="inp" id="cd-f" name="firstName" required maxLength={80} /></div>
        <div><label htmlFor="cd-l">Last name</label><input className="inp" id="cd-l" name="lastName" maxLength={80} /></div></div>
      <div className="row2"><div><label htmlFor="cd-e">Email <span className="req">*</span></label><input className="inp" id="cd-e" name="email" type="email" required /></div>
        <div><label htmlFor="cd-p">Mobile</label><input className="inp" id="cd-p" name="phone" type="tel" placeholder="+91 98xxxxxxxx" /></div></div>
      <div className="row2"><div><label htmlFor="cd-c">Current company</label><input className="inp" id="cd-c" name="currentCompany" maxLength={120} /></div>
        <div><label htmlFor="cd-ct">Current title</label><input className="inp" id="cd-ct" name="currentTitle" maxLength={120} /></div></div>
      {refer ? null : <>
        <div className="row3"><div><label htmlFor="cd-x">Experience (years)</label><input className="inp" id="cd-x" name="experienceYears" maxLength={10} /></div>
          <div><label htmlFor="cd-cc">Current CTC</label><input className="inp" id="cd-cc" name="currentCtc" maxLength={30} /></div>
          <div><label htmlFor="cd-ec">Expected CTC</label><input className="inp" id="cd-ec" name="expectedCtc" maxLength={30} /></div></div>
        <div className="row2"><div><label htmlFor="cd-n">Notice period (days)</label><input className="inp" id="cd-n" name="noticeDays" inputMode="numeric" maxLength={3} /></div>
          {sources ? <div><label htmlFor="cd-s">Source</label><select className="inp" id="cd-s" name="source" defaultValue={source ?? sources[0]}>{sources.map((s) => <option key={s}>{s}</option>)}</select></div> : <div />}</div>
      </>}
      <div className="row2"><div><label htmlFor="cd-li">LinkedIn profile</label><input className="inp" id="cd-li" name="linkedin" maxLength={200} placeholder="https://linkedin.com/in/…" /></div>
        <div><label htmlFor="cd-r">Resume (PDF or Word, up to 4 MB){refer ? "" : ""}</label><input className="inp" id="cd-r" name="resume" type="file" accept=".pdf,.doc,.docx" /></div></div>
    </>
  );
}

export function AddCandidateButton({ jobId, sources, label = "+ Add Candidate" }: { jobId: number; sources: string[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <>
      <button type="button" className="btn pri" onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Add candidate" sub="They start in the first stage of this job's hiring flow. Duplicates are checked by email and phone." wide>
        <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); fd.set("jobId", String(jobId)); run(() => addCandidate(fd), (r) => { setOpen(false); router.push(`/hire/candidates/${r.id}`); }); }}>
          <div className="modal-b regf"><CandFields sources={sources} />
            <label className="chk"><input type="checkbox" name="consent" /> The candidate agreed to us storing their details for hiring (DPDP consent)</label></div>
          <Foot onClose={() => setOpen(false)} busy={busy} label="Add candidate" />
        </form>
      </Modal>
    </>
  );
}

export function ReferForm({ jobs }: { jobs: { id: number; title: string }[] }) {
  const [busy, run] = useRun();
  const router = useRouter();
  const [jobId, setJobId] = useState(jobs[0]?.id ?? 0);
  return (
    <form className="regf" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const fd = new FormData(form); fd.set("jobId", String(jobId)); run(() => referCandidate(fd), () => { form.reset(); router.refresh(); }); }}>
      <div><label htmlFor="rf-j">Job <span className="req">*</span></label><select className="inp" id="rf-j" value={jobId} onChange={(e) => setJobId(Number(e.target.value))}>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select></div>
      <CandFields refer />
      <div><label htmlFor="rf-w">Why are they a good fit?</label><textarea className="inp" id="rf-w" name="why" rows={3} maxLength={1000} /></div>
      <div><button type="submit" className="btn pri" disabled={busy || !jobs.length}>{busy ? "Sending…" : "Refer"}</button></div>
    </form>
  );
}

export function CareerApplyForm({ jobId }: { jobId: number }) {
  const [busy, run] = useRun();
  const [sent, setSent] = useState(false);
  if (sent) return <div className="card empty" style={{ padding: 32 }}><h3>Thanks! Your application is in.</h3><p className="muted">We&apos;ll review it and get in touch by email.</p></div>;
  return (
    <form className="regf" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); fd.set("jobId", String(jobId)); run(() => careerApply(fd), () => setSent(true)); }}>
      <CandFields />
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999 }} />
      <label className="chk"><input type="checkbox" name="consent" required /> I agree that ZOInvest may store and use my details to consider me for this and similar roles. I can ask for them to be deleted at any time.</label>
      <div><button type="submit" className="btn pri" disabled={busy}>{busy ? "Sending…" : "Submit application"}</button></div>
    </form>
  );
}

/* ───────── Pipeline: stage moves, board, list ───────── */

export function StageActions({ id, stage, flow, reasons, isAdmin, pool, archived }: { id: number; stage: string; flow: string[]; reasons: string[]; isAdmin: boolean; pool: boolean; archived: boolean }) {
  const [busy, run] = useRun();
  const router = useRouter();
  const [arch, setArch] = useState(false);
  const [reason, setReason] = useState(reasons[0] ?? "");
  const [keep, setKeep] = useState(false);
  const inFlow = flow.slice(0, -2).includes(stage);
  const next = inFlow ? flow[flow.indexOf(stage) + 1] : null;
  return (
    <div className="row-acts">
      {inFlow ? <>
        <select className="inp sm" aria-label="Move to stage" value={stage} disabled={busy} onChange={(e) => run(() => moveStage(id, e.target.value), (r) => r.id ? router.push(`/org/onboarding/candidates/${r.id}`) : router.refresh())}>
          {flow.filter((s) => s !== HIRED && (s !== PREBOARDING || isAdmin)).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        {next && (next !== PREBOARDING || isAdmin) ? <button type="button" className="btn pri sm" disabled={busy} onClick={() => run(() => moveStage(id, next), (r) => r.id ? router.push(`/org/onboarding/candidates/${r.id}`) : router.refresh())}>Move to {next}</button> : null}
        <button type="button" className="btn out sm" onClick={() => setArch(true)}>Archive</button>
      </> : null}
      {archived ? <button type="button" className="btn out sm" disabled={busy} onClick={() => run(() => restoreApplication(id), () => router.refresh())}>Restore</button> : null}
      <button type="button" className="btn out sm" disabled={busy} onClick={() => run(() => setTalentPool(id, !pool), () => router.refresh())}>{pool ? "Remove from Talent Pool" : "Add to Talent Pool"}</button>
      <Modal open={arch} onClose={() => setArch(false)} title="Archive candidate" sub="Archived with a reason, never deleted, so you can report on it and re-engage them later.">
        <div className="modal-b regf"><div><label htmlFor="ar-r">Reason</label><select className="inp" id="ar-r" value={reason} onChange={(e) => setReason(e.target.value)}>{reasons.map((r) => <option key={r}>{r}</option>)}</select></div>
          <label className="chk"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep them in the Talent Pool for future jobs</label></div>
        <Foot onClose={() => setArch(false)} busy={busy} label="Archive" danger go={() => run(() => archiveApplication(id, reason, keep), () => { setArch(false); router.refresh(); })} />
      </Modal>
    </div>
  );
}

export type BoardCard = { id: number; name: string; sub: string; stage: string; days: number; source: string; pool: boolean };

/** Kanban: drag a card to another column to move the candidate. */
export function Board({ cols, cards, isAdmin }: { cols: string[]; cards: BoardCard[]; isAdmin: boolean }) {
  const [busy, run] = useRun();
  const router = useRouter();
  const [over, setOver] = useState<string | null>(null);
  const drop = (stage: string, id: number) => {
    const c = cards.find((x) => x.id === id);
    if (!c || c.stage === stage) return;
    if (stage === HIRED) { toast("Hire from Org > Onboarding > Preboarding with “Add as employee”.", "err"); return; }
    if (stage === PREBOARDING && !isAdmin) { toast("Only HR can move a candidate to preboarding.", "err"); return; }
    if (stage === ARCHIVED) { router.push(`/hire/candidates/${id}?archive=1`); return; }
    run(() => moveStage(id, stage), () => router.refresh());
  };
  return (
    <div className={`hr-board ${busy ? "busy" : ""}`}>
      {cols.map((col) => {
        const list = cards.filter((c) => c.stage === col);
        return (
          <section key={col} className={`hr-col ${over === col ? "over" : ""} ${col === ARCHIVED ? "arch" : col === HIRED ? "hired" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setOver(col); }} onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); setOver(null); drop(col, Number(e.dataTransfer.getData("text/plain"))); }} aria-label={`${col}, ${list.length} candidates`}>
            <header><b>{col}</b><span>{list.length}</span></header>
            <div className="hr-col-b">
              {list.map((c) => (
                <Link key={c.id} href={`/hire/candidates/${c.id}`} className="hr-card" draggable={![HIRED, ARCHIVED, PREBOARDING].includes(c.stage)}
                  onDragStart={(e) => e.dataTransfer.setData("text/plain", String(c.id))}>
                  <b>{c.name}</b><small>{c.sub}</small>
                  <span className="hr-card-f"><span>{c.source}</span><span>{c.days === 0 ? "today" : `${c.days}d in stage`}</span></span>
                  {c.pool ? <span className="pill pri sm">Talent Pool</span> : null}
                </Link>
              ))}
              {!list.length ? <p className="muted small">No one here.</p> : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export type ListRow = { id: number; name: string; email: string; job: string; stage: string; source: string; since: string; pool: boolean; reason?: string | null };

/** Table with bulk move / archive (Keka list view). */
export function CandidateList({ rows, flow, reasons, showJob }: { rows: ListRow[]; flow?: string[]; reasons: string[]; showJob?: boolean }) {
  const [sel, setSel] = useState<number[]>([]);
  const [busy, run] = useRun();
  const router = useRouter();
  const [stage, setStage] = useState("");
  const [reason, setReason] = useState(reasons[0] ?? "");
  const all = rows.length > 0 && sel.length === rows.length;
  return (
    <>
      {sel.length ? (
        <div className="hr-bulk card"><b>{sel.length} selected</b>
          {flow ? <><select className="inp sm" aria-label="Move selected to" value={stage} onChange={(e) => setStage(e.target.value)}><option value="">Move to…</option>{flow.filter((s) => s !== HIRED && s !== PREBOARDING).map((s) => <option key={s}>{s}</option>)}</select>
            <button type="button" className="btn pri sm" disabled={busy || !stage} onClick={() => run(() => bulkMove(sel, stage), () => { setSel([]); router.refresh(); })}>Move</button></> : null}
          <select className="inp sm" aria-label="Archive reason" value={reason} onChange={(e) => setReason(e.target.value)}>{reasons.map((r) => <option key={r}>{r}</option>)}</select>
          <button type="button" className="btn out sm" disabled={busy} onClick={() => { if (confirm(`Archive ${sel.length} candidate(s) with “${reason}”?`)) run(() => bulkArchive(sel, reason), () => { setSel([]); router.refresh(); }); }}>Archive</button>
          <button type="button" className="btn out sm" onClick={() => setSel([])}>Clear</button>
        </div>
      ) : null}
      <section className="card scroll-x">
        <table className="grid">
          <thead><tr><th><input type="checkbox" aria-label="Select all" checked={all} onChange={(e) => setSel(e.target.checked ? rows.map((r) => r.id) : [])} /></th><th>Candidate</th>{showJob ? <th>Job</th> : null}<th>Stage</th><th>Source</th><th>In stage since</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><input type="checkbox" aria-label={`Select ${r.name}`} checked={sel.includes(r.id)} onChange={(e) => setSel(e.target.checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} /></td>
                <td><Link href={`/hire/candidates/${r.id}`} className="person"><span><b>{r.name}</b><small>{r.email}</small></span></Link></td>
                {showJob ? <td>{r.job}</td> : null}
                <td><span className={`pill ${r.stage === ARCHIVED ? "bad" : r.stage === HIRED ? "ok" : r.stage === PREBOARDING ? "pri" : ""}`}>{r.stage}</span>{r.reason ? <div className="muted small">{r.reason}</div> : null}{r.pool ? <div><span className="pill pri sm">Talent Pool</span></div> : null}</td>
                <td>{r.source}</td><td>{r.since}</td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={showJob ? 6 : 5} className="empty">No candidates here.</td></tr> : null}
          </tbody>
        </table>
      </section>
    </>
  );
}

/* ───────── Interviews and scorecards ───────── */

export function ScheduleButton({ applicationId, people, stage }: { applicationId: number; people: Opt[]; stage: string }) {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState({ date: today(), time: "11:00", minutes: 45, mode: "video" as "video" | "in_person" | "phone", where: "", interviewerIds: [] as number[] });
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <>
      <button type="button" className="btn pri sm" onClick={() => setOpen(true)}>Schedule interview</button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Schedule ${stage}`} sub="Interviewers get a notification and an Inbox task to fill the scorecard. They can add it to their calendar from the interview." wide>
        <div className="modal-b regf">
          <div className="row3"><div><label htmlFor="iv-d">Date</label><input className="inp" id="iv-d" type="date" min={today()} value={a.date} onChange={(e) => setA({ ...a, date: e.target.value })} /></div>
            <div><label htmlFor="iv-t">Time (IST)</label><input className="inp" id="iv-t" type="time" value={a.time} onChange={(e) => setA({ ...a, time: e.target.value })} /></div>
            <div><label htmlFor="iv-m">Duration</label><select className="inp" id="iv-m" value={a.minutes} onChange={(e) => setA({ ...a, minutes: Number(e.target.value) })}>{[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} min</option>)}</select></div></div>
          <div className="row2"><div><label htmlFor="iv-mo">Mode</label><select className="inp" id="iv-mo" value={a.mode} onChange={(e) => setA({ ...a, mode: e.target.value as "video" })}><option value="video">Video call</option><option value="in_person">In person</option><option value="phone">Phone</option></select></div>
            <div><label htmlFor="iv-w">{a.mode === "video" ? "Meeting link" : a.mode === "in_person" ? "Room / address" : "Number to call"}</label><input className="inp" id="iv-w" maxLength={300} value={a.where} onChange={(e) => setA({ ...a, where: e.target.value })} /></div></div>
          <div><label>Interviewers <span className="req">*</span></label>
            <div className="hr-chips">{people.map((p) => <label key={p.id} className={`chip ${a.interviewerIds.includes(p.id) ? "on" : ""}`}><input type="checkbox" checked={a.interviewerIds.includes(p.id)} onChange={(e) => setA({ ...a, interviewerIds: e.target.checked ? [...a.interviewerIds, p.id] : a.interviewerIds.filter((x) => x !== p.id) })} />{p.name}</label>)}</div></div>
        </div>
        <Foot onClose={() => setOpen(false)} busy={busy} label="Schedule" off={!a.interviewerIds.length} go={() => run(() => scheduleInterview({ applicationId, ...a }), () => { setOpen(false); router.refresh(); })} />
      </Modal>
    </>
  );
}

export function CancelInterviewButton({ id }: { id: number }) {
  const [busy, run] = useRun();
  const router = useRouter();
  return <button type="button" className="btn out sm" disabled={busy} onClick={() => { if (confirm("Cancel this interview? Interviewers will be told.")) run(() => cancelInterview(id), () => router.refresh()); }}>Cancel</button>;
}

export function ScorecardForm({ interviewId, criteria, existing, autoOpen }: { interviewId: number; criteria: string[]; existing?: { ratings: Record<string, number>; recommendation: string; notes: string | null } | null; autoOpen?: boolean }) {
  const [open, setOpen] = useState(!!autoOpen);
  const [r, setR] = useState<Record<string, number>>(existing?.ratings ?? {});
  const [reco, setReco] = useState(existing?.recommendation ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <>
      <button type="button" className={`btn sm ${existing ? "out" : "pri"}`} onClick={() => setOpen(true)}>{existing ? "Edit my scorecard" : "Fill scorecard"}</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Interview scorecard" sub="Rate each criterion from 1 (poor) to 5 (excellent)." wide>
        <div className="modal-b regf">
          {criteria.map((c) => (
            <div key={c} className="hr-rate"><span>{c}</span>
              <div role="radiogroup" aria-label={c}>{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={r[c] === n} className={`hr-star ${r[c] >= n ? "on" : ""}`} onClick={() => setR({ ...r, [c]: n })} aria-label={`${n} of 5`}>★</button>)}</div></div>
          ))}
          <div><label>Recommendation <span className="req">*</span></label>
            <div className="seg">{Object.entries(RECO).map(([k, [l]]) => <button key={k} type="button" className={`btn sm ${reco === k ? "pri" : "out"}`} style={{ borderRadius: 0 }} onClick={() => setReco(k)}>{l}</button>)}</div></div>
          <div><label htmlFor="sc-n">Notes <span className="req">*</span></label><textarea className="inp" id="sc-n" rows={5} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Strengths, concerns, and anything the next round should probe." /></div>
        </div>
        <Foot onClose={() => setOpen(false)} busy={busy} label="Submit scorecard" off={!reco || criteria.some((c) => !r[c])}
          go={() => run(() => submitScorecard({ interviewId, ratings: r, recommendation: reco, notes }), () => { setOpen(false); router.refresh(); })} />
      </Modal>
    </>
  );
}

export function CommentBox({ id }: { id: number }) {
  const [text, setText] = useState("");
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <form className="hr-comment" onSubmit={(e) => { e.preventDefault(); run(() => commentApplication(id, text), () => { setText(""); router.refresh(); }); }}>
      <textarea className="inp" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note for the hiring team…" aria-label="Comment" />
      <button type="submit" className="btn out sm" disabled={busy || text.trim().length < 2}>Comment</button>
    </form>
  );
}

export function TagsEditor({ id, tags }: { id: number; tags: string[] }) {
  const [v, setV] = useState(tags.join(", "));
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <form className="hr-tags" onSubmit={(e) => { e.preventDefault(); run(() => setTags(id, v.split(",")), () => router.refresh()); }}>
      <input className="inp sm" value={v} onChange={(e) => setV(e.target.value)} placeholder="Tags, comma separated" aria-label="Tags" maxLength={300} />
      <button type="submit" className="btn out sm" disabled={busy}>Save tags</button>
    </form>
  );
}

/* ───────── Settings ───────── */

export function HireSettingsForm({ s }: { s: HireSettings }) {
  const [a, setA] = useState(s);
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <form className="hr-form" onSubmit={(e) => { e.preventDefault(); run(() => saveHireSettings(a), () => router.refresh()); }}>
      <section className="card"><div className="card-h"><h3>Hiring flow</h3></div><div className="regf">
        <ListEditor label="Default stages for new jobs" items={a.stages} onChange={(x) => setA({ ...a, stages: x })} hint={`Each job can change its own. ${PREBOARDING}, ${HIRED} and ${ARCHIVED} are fixed.`} />
        <ListEditor label="Default scorecard criteria" items={a.scorecard} onChange={(x) => setA({ ...a, scorecard: x })} />
      </div></section>
      <section className="card"><div className="card-h"><h3>Archive reasons and sources</h3></div><div className="regf row2">
        <ListEditor label="Archive reasons" items={a.archiveReasons} onChange={(x) => setA({ ...a, archiveReasons: x })} max={30} />
        <ListEditor label="Candidate sources" items={a.sources} onChange={(x) => setA({ ...a, sources: x })} max={30} />
      </div></section>
      <section className="card"><div className="card-h"><h3>Job ID, duplicates and reapplication</h3></div><div className="regf row2">
        <div><label htmlFor="hs-p">Job ID prefix</label><input className="inp" id="hs-p" maxLength={6} value={a.jobPrefix} onChange={(e) => setA({ ...a, jobPrefix: e.target.value.toUpperCase() })} /><p className="muted small">Jobs are numbered {a.jobPrefix}-001, {a.jobPrefix}-002…</p></div>
        <div><label htmlFor="hs-c">Reapplication cool-off (days)</label><input className="inp" id="hs-c" type="number" min={0} max={365} value={a.coolOffDays} onChange={(e) => setA({ ...a, coolOffDays: Number(e.target.value) })} /><p className="muted small">Someone archived from a job can apply to it again after this many days. Duplicates are matched on email and phone.</p></div>
      </div></section>
      <div className="hr-form-f"><button type="submit" className="btn pri" disabled={busy}>{busy ? "Saving…" : "Save settings"}</button></div>
    </form>
  );
}

/* ───────── Background verification (Org → Onboarding) ───────── */


export function BgvButton({ candidateId, value, label = "Update" }: { candidateId: number; value: { status: string; agency?: string; note?: string } | null; label?: string }) {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState({ status: value?.status ?? "in_progress", agency: value?.agency ?? "", note: value?.note ?? "" });
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <>
      <button type="button" className="btn out sm" onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Background verification" sub="Record where the check stands. A discrepancy needs a note; it doesn't block hiring on its own.">
        <div className="modal-b regf">
          <div><label htmlFor="bg-s">Status</label><select className="inp" id="bg-s" value={a.status} onChange={(e) => setA({ ...a, status: e.target.value })}>{Object.entries(BGV_LABEL).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label htmlFor="bg-a">Agency</label><input className="inp" id="bg-a" maxLength={80} value={a.agency} onChange={(e) => setA({ ...a, agency: e.target.value })} placeholder="e.g. AuthBridge, in-house" /></div>
          <div><label htmlFor="bg-n">Note{a.status === "discrepancy" ? <span className="req"> *</span> : null}</label><textarea className="inp" id="bg-n" rows={3} maxLength={1000} value={a.note} onChange={(e) => setA({ ...a, note: e.target.value })} /></div>
        </div>
        <Foot onClose={() => setOpen(false)} busy={busy} label="Save" go={() => run(() => saveBgv({ candidateId, ...a }), () => { setOpen(false); router.refresh(); })} />
      </Modal>
    </>
  );
}
