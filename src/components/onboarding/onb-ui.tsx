"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  archiveCandidate, deleteOnboardingTemplate, hireCandidate, newPortalLink, portalRespond, portalUpload, releaseOffer, saveCandidate,
  saveOnboardingSettings, saveOnboardingTemplate, setOfferResponse, updateOnboardingTask, verifyDoc,
} from "@/app/actions/onboarding";
import { fillOffer, PLACEHOLDERS, TASK_WHEN, type OnboardingSettings } from "@/lib/onboarding-rules";
import { OWNER } from "@/lib/exit-rules";
import { fD } from "@/lib/fmt";
import { toast } from "@/components/toast";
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
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

type Opt = { id: number; name: string };
export type Lookups = { departments: Opt[]; locations: Opt[]; managers: Opt[] };
export type CandForm = { id: number | null; firstName: string; lastName: string; email: string; phone: string; gender: string; designation: string; departmentId: number | null; locationId: number | null; managerId: number | null; employmentType: "full_time" | "intern" | "contract" | "consultant"; joiningDate: string };
const EMPTY: CandForm = { id: null, firstName: "", lastName: "", email: "", phone: "", gender: "", designation: "", departmentId: null, locationId: null, managerId: null, employmentType: "full_time", joiningDate: "" };

/** Keka "Add candidate": the minimum record needed to start preboarding. */
export function CandidateButton({ lk, value, label = "+ Add candidate" }: { lk: Lookups; value?: CandForm; label?: string }) {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState<CandForm>(value ?? { ...EMPTY, locationId: lk.locations[0]?.id ?? null });
  const [busy, run] = useRun();
  const router = useRouter();
  const sel = (k: "departmentId" | "locationId" | "managerId", l: string, opts: Opt[]) => (
    <div><label htmlFor={`cf-${k}`}>{l}</label><select className="inp" id={`cf-${k}`} value={a[k] ?? ""} onChange={(e) => setA({ ...a, [k]: e.target.value ? Number(e.target.value) : null })}><option value="">Select</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
  );
  return (
    <>
      <button type="button" className={value ? "btn out" : "btn pri"} onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={value ? "Edit candidate" : "Add candidate"} wide>
        <div className="modal-b regf">
          <div className="row2">
            <div><label htmlFor="cf-f">First name <span className="req">*</span></label><input className="inp" id="cf-f" maxLength={80} value={a.firstName} onChange={(e) => setA({ ...a, firstName: e.target.value })} autoFocus /></div>
            <div><label htmlFor="cf-l">Last name</label><input className="inp" id="cf-l" maxLength={80} value={a.lastName} onChange={(e) => setA({ ...a, lastName: e.target.value })} /></div>
          </div>
          <div className="row2">
            <div><label htmlFor="cf-e">Email <span className="req">*</span></label><input className="inp" type="email" id="cf-e" value={a.email} onChange={(e) => setA({ ...a, email: e.target.value })} placeholder="Their personal email" /></div>
            <div><label htmlFor="cf-p">Mobile</label><input className="inp" type="tel" id="cf-p" value={a.phone} onChange={(e) => setA({ ...a, phone: e.target.value })} placeholder="+91 98xxxxxxxx" /></div>
          </div>
          <div className="row2">
            <div><label htmlFor="cf-g">Gender</label><select className="inp" id="cf-g" value={a.gender} onChange={(e) => setA({ ...a, gender: e.target.value })}><option value="">Select</option><option>Female</option><option>Male</option><option>Non-binary</option><option>Prefer not to say</option></select></div>
            <div><label htmlFor="cf-t">Job title</label><input className="inp" id="cf-t" maxLength={120} value={a.designation} onChange={(e) => setA({ ...a, designation: e.target.value })} /></div>
          </div>
          <div className="row2">{sel("departmentId", "Department", lk.departments)}{sel("locationId", "Work location", lk.locations)}</div>
          <div className="row2">{sel("managerId", "Reporting manager", lk.managers)}
            <div><label htmlFor="cf-w">Worker type</label><select className="inp" id="cf-w" value={a.employmentType} onChange={(e) => setA({ ...a, employmentType: e.target.value as CandForm["employmentType"] })}><option value="full_time">Full time</option><option value="intern">Intern</option><option value="contract">Contract</option><option value="consultant">Consultant</option></select></div>
          </div>
          <div className="row2"><div><label htmlFor="cf-j">Expected joining date</label><input className="inp" type="date" id="cf-j" value={a.joiningDate} onChange={(e) => setA({ ...a, joiningDate: e.target.value })} /></div></div>
        </div>
        <Foot onClose={() => setOpen(false)} busy={busy} label={value ? "Save" : "Add candidate"} off={!a.firstName.trim() || !a.email.trim()}
          go={() => run(() => saveCandidate(a), (r) => { setOpen(false); if (!value && r.id) router.push(`/org/onboarding/candidates/${r.id}`); else router.refresh(); })} />
      </Modal>
    </>
  );
}

export type OfferCtx = { candidateId: number; template: string; values: Partial<Record<(typeof PLACEHOLDERS)[number], string>>; offer: { ctc: string; joiningDate: string; letter: string } | null; joiningDate: string | null };

/** Create / revise the offer from the template; placeholders fill in as you type. */
export function OfferButton({ ctx }: { ctx: OfferCtx }) {
  const [open, setOpen] = useState(false);
  const [ctc, setCtc] = useState(ctx.offer?.ctc ?? "");
  const [doj, setDoj] = useState(ctx.offer?.joiningDate ?? ctx.joiningDate ?? "");
  const fill = (c: string, d: string) => fillOffer(ctx.template, { ...ctx.values, ctc: c || "{{ctc}}", joining_date: d ? fD(d) : "{{joining_date}}" });
  const [letter, setLetter] = useState(ctx.offer?.letter ?? fill(ctc, doj));
  const [touched, setTouched] = useState(!!ctx.offer);
  const [busy, run] = useRun();
  const router = useRouter();
  const upd = (c: string, d: string) => { setCtc(c); setDoj(d); if (!touched) setLetter(fill(c, d)); };
  return (
    <>
      <button type="button" className="btn pri" onClick={() => setOpen(true)}>{ctx.offer ? "Revise offer" : "Create offer"}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={ctx.offer ? "Revise offer" : "Create and release offer"} wide>
        <div className="modal-b regf">
          <div className="row2">
            <div><label htmlFor="of-c">Annual CTC <span className="req">*</span></label><input className="inp" id="of-c" value={ctc} maxLength={60} onChange={(e) => upd(e.target.value, doj)} placeholder="e.g. ₹12,00,000" /></div>
            <div><label htmlFor="of-d">Joining date <span className="req">*</span></label><input className="inp" type="date" id="of-d" min={today()} value={doj} onChange={(e) => upd(ctc, e.target.value)} /></div>
          </div>
          <div><label htmlFor="of-l">Offer letter <small className="muted">From the template in Settings. Edit it for this candidate if needed.</small></label>
            <textarea className="inp" id="of-l" rows={14} value={letter} onChange={(e) => { setTouched(true); setLetter(e.target.value); }} /></div>
          {/\{\{\w+\}\}/.test(letter) ? <div className="cur">Some placeholders are still empty: {[...new Set(letter.match(/\{\{\w+\}\}/g))].join(", ")}. Fill in the candidate details or edit the letter.</div> : null}
        </div>
        <Foot onClose={() => setOpen(false)} busy={busy} label={ctx.offer ? "Release revised offer" : "Release offer"} off={!ctc.trim() || !doj}
          go={() => run(() => releaseOffer({ candidateId: ctx.candidateId, ctc, joiningDate: doj, letter }), () => { setOpen(false); router.refresh(); })} />
      </Modal>
    </>
  );
}

export function CandidateActions({ id, stage, token }: { id: number; stage: string; token: string }) {
  const [dlg, setDlg] = useState<"accept" | "decline" | "archive" | "hire" | "link" | null>(null);
  const [note, setNote] = useState("");
  const [busy, run] = useRun();
  const router = useRouter();
  const close = () => { setDlg(null); setNote(""); };
  const after = () => { close(); router.refresh(); };
  const link = typeof window === "undefined" ? `/join/${token}` : `${location.origin}/join/${token}`;
  const open = !["hired", "archived"].includes(stage);
  return (
    <div className="acts" style={{ flexWrap: "wrap" }}>
      {open ? <button type="button" className="btn out" onClick={() => { navigator.clipboard?.writeText(link).then(() => toast("Portal link copied. Send it to the candidate."), () => setDlg("link")); }}>Copy portal link</button> : null}
      {stage === "offer_released" ? <><button type="button" className="btn out" onClick={() => setDlg("accept")}>Mark accepted</button><button type="button" className="btn out" onClick={() => setDlg("decline")}>Mark declined</button></> : null}
      {stage === "offer_accepted" ? <button type="button" className="btn ok" onClick={() => setDlg("hire")}>Add as employee</button> : null}
      {open ? <button type="button" className="btn out" onClick={() => setDlg("archive")}>Archive</button> : null}
      <Modal open={dlg === "link"} onClose={close} title="Candidate portal link">
        <div className="modal-b regf"><div>Send this link to the candidate. Anyone with it can see the offer and upload documents, so share it only with them.</div><input className="inp" readOnly value={link} onFocus={(e) => e.currentTarget.select()} /></div>
        <div className="drawer-f"><button type="button" className="btn out" disabled={busy} onClick={() => run(() => newPortalLink(id), after)}>Make a new link</button><button type="button" className="btn pri" onClick={close}>Done</button></div>
      </Modal>
      <Modal open={dlg === "accept" || dlg === "decline"} onClose={close} title={dlg === "accept" ? "Mark offer accepted" : "Mark offer declined"}>
        <div className="modal-b regf"><div>Use this when the candidate replied outside the portal.</div><div><label htmlFor="rs-n">{dlg === "decline" ? "Reason" : "Note"}</label><textarea className="inp" id="rs-n" value={note} onChange={(e) => setNote(e.target.value)} /></div></div>
        <Foot onClose={close} busy={busy} label="Save" danger={dlg === "decline"} go={() => run(() => setOfferResponse(id, dlg === "accept", note), after)} />
      </Modal>
      <Modal open={dlg === "archive"} onClose={close} title="Archive candidate">
        <div className="modal-b regf"><div><label htmlFor="ar-n">Reason <span className="req">*</span></label><textarea className="inp" id="ar-n" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Declined, no-show, position closed" /></div></div>
        <Foot onClose={close} busy={busy} label="Archive" danger off={note.trim().length < 3} go={() => run(() => archiveCandidate(id, note), after)} />
      </Modal>
      <Modal open={dlg === "hire"} onClose={close} title="Add as employee">
        <div className="modal-b">This creates the employee record with the next employee number, sets their status to <b>Onboarding</b> until the joining date, and assigns the onboarding tasks to the joiner, their manager and HR.</div>
        <Foot onClose={close} busy={busy} label="Add as employee" go={() => run(() => hireCandidate(id), (r) => { close(); if (r.id) router.push(`/org/onboarding/joiners/${r.id}`); })} />
      </Modal>
    </div>
  );
}

export function DocVerify({ id, index, name, status }: { id: number; index: number; name: string; status: string }) {
  const [rej, setRej] = useState(false);
  const [note, setNote] = useState("");
  const [busy, run] = useRun();
  const router = useRouter();
  if (status !== "uploaded") return null;
  return (
    <div className="acts">
      <button type="button" className="btn ok sm" disabled={busy} onClick={() => run(() => verifyDoc(id, index, "verified", ""), () => router.refresh())}>Verify</button>
      <button type="button" className="btn out sm" onClick={() => setRej(true)}>Reject</button>
      <Modal open={rej} onClose={() => setRej(false)} title={`Reject ${name}`}>
        <div className="modal-b regf"><div><label htmlFor="dv-n">What is wrong? <span className="req">*</span></label><textarea className="inp" id="dv-n" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. The photo is blurred" /></div></div>
        <Foot onClose={() => setRej(false)} busy={busy} label="Reject" danger off={note.trim().length < 3} go={() => run(() => verifyDoc(id, index, "rejected", note), () => { setRej(false); router.refresh(); })} />
      </Modal>
    </div>
  );
}

/* ───────── Onboarding tasks ───────── */

export function OnbTaskStatus({ id, status, kind, hasFile }: { id: number; status: "not_started" | "in_progress" | "done"; kind: "general" | "document"; hasFile: boolean }) {
  const [busy, run] = useRun();
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const send = (s: string) => {
    const fd = new FormData();
    fd.set("id", String(id)); fd.set("status", s);
    const f = file.current?.files?.[0];
    if (f) fd.set("file", f);
    run(() => updateOnboardingTask(fd), () => router.refresh());
  };
  if (status === "done") return <button type="button" className="btn out sm" disabled={busy} onClick={() => send("in_progress")}>Reopen</button>;
  return (
    <div className="acts" style={{ flexWrap: "wrap" }}>
      {kind === "document" ? <input ref={file} type="file" aria-label="Upload the document" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx" className="onb-file" /> : null}
      <button type="button" className="btn ok sm" disabled={busy} onClick={() => { if (kind === "document" && !hasFile && !file.current?.files?.length) { toast("Choose the file first.", "err"); return; } send("done"); }}>{kind === "document" ? "Upload & finish" : "Mark done"}</button>
    </div>
  );
}

type OTpl = { id: number; title: string; description: string | null; owner: "employee" | "manager" | "hr"; stage: "before_joining" | "joining_day" | "after_joining"; days: number; kind: "general" | "document"; active: boolean };
export function OnbTemplateTools({ row }: { row?: OTpl }) {
  const [open, setOpen] = useState(false);
  const [del, setDel] = useState(false);
  const [a, setA] = useState({ title: row?.title ?? "", description: row?.description ?? "", owner: row?.owner ?? ("hr" as OTpl["owner"]), stage: row?.stage ?? ("before_joining" as OTpl["stage"]), days: row?.days ?? 1, kind: row?.kind ?? ("general" as OTpl["kind"]), active: row?.active ?? true });
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <>
      {row ? <div className="acts">
        <button type="button" className="iconbtn" aria-label={`Edit ${row.title}`} data-tip="Edit" onClick={() => setOpen(true)}><Pencil /></button>
        <button type="button" className="iconbtn" aria-label={`Delete ${row.title}`} data-tip="Delete" onClick={() => setDel(true)}><Bin /></button></div>
        : <button type="button" className="btn pri" onClick={() => setOpen(true)}>+ Add task</button>}
      <Modal open={open} onClose={() => setOpen(false)} title={row ? "Edit onboarding task" : "Add onboarding task"}>
        <div className="modal-b regf">
          <div><label htmlFor="ot-t">Task name <span className="req">*</span></label><input className="inp" id="ot-t" maxLength={120} value={a.title} onChange={(e) => setA({ ...a, title: e.target.value })} /></div>
          <div><label htmlFor="ot-d">Description</label><textarea className="inp" id="ot-d" maxLength={500} value={a.description} onChange={(e) => setA({ ...a, description: e.target.value })} /></div>
          <div className="row2">
            <div><label htmlFor="ot-k">Task type</label><select className="inp" id="ot-k" value={a.kind} onChange={(e) => setA({ ...a, kind: e.target.value as OTpl["kind"] })}><option value="general">General task</option><option value="document">Document collection</option></select></div>
            <div><label htmlFor="ot-o">Owner</label><select className="inp" id="ot-o" value={a.owner} onChange={(e) => setA({ ...a, owner: e.target.value as OTpl["owner"] })}>{Object.entries(OWNER).map(([k, l]) => <option key={k} value={k}>{k === "employee" ? "New joiner" : l}</option>)}</select></div>
          </div>
          <div className="row2">
            <div><label htmlFor="ot-s">When</label><select className="inp" id="ot-s" value={a.stage} onChange={(e) => setA({ ...a, stage: e.target.value as OTpl["stage"] })}>{Object.entries(TASK_WHEN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            {a.stage !== "joining_day" ? <div><label htmlFor="ot-n">Days {a.stage === "before_joining" ? "before" : "after"} joining</label><input className="inp" type="number" min={0} max={120} id="ot-n" value={a.days} onChange={(e) => setA({ ...a, days: Number(e.target.value) })} /></div> : <div />}
          </div>
          <Check on={a.active} set={(v) => setA({ ...a, active: v })} title="Active: assign it to new joiners" />
        </div>
        <Foot onClose={() => setOpen(false)} busy={busy} label="Save" off={a.title.trim().length < 3} go={() => run(() => saveOnboardingTemplate({ id: row?.id ?? null, ...a }), () => { setOpen(false); router.refresh(); })} />
      </Modal>
      <Modal open={del} onClose={() => setDel(false)} title="Delete onboarding task">
        <div className="modal-b">Delete <b>{row?.title}</b>? Tasks already assigned to joiners stay.</div>
        <Foot onClose={() => setDel(false)} busy={busy} label="Delete" danger go={() => run(() => deleteOnboardingTemplate(row!.id), () => { setDel(false); router.refresh(); })} />
      </Modal>
    </>
  );
}

export function OnbSettingsForm({ s }: { s: OnboardingSettings }) {
  const [c, setC] = useState(s);
  const [busy, run] = useRun();
  return (
    <div className="card card-b regf ex-set">
      <h3>Documents to collect from candidates</h3>
      <div className="onb-docs">{c.documents.map((d, i) => (
        <div key={i} className="onb-doc-row">
          <input className="inp" aria-label="Document name" value={d.name} maxLength={80} onChange={(e) => setC({ ...c, documents: c.documents.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} />
          <label><input type="checkbox" checked={d.required} onChange={(e) => setC({ ...c, documents: c.documents.map((x, j) => j === i ? { ...x, required: e.target.checked } : x) })} /> Required</label>
          <button type="button" className="iconbtn" aria-label={`Remove ${d.name}`} onClick={() => setC({ ...c, documents: c.documents.filter((_, j) => j !== i) })}><Bin /></button>
        </div>
      ))}<div><button type="button" className="btn out sm" onClick={() => setC({ ...c, documents: [...c.documents, { name: "", required: false }] })}>+ Add document</button></div></div>
      <p className="muted small" style={{ margin: 0 }}>Changes apply to candidates added from now on.</p>
      <h3>Offer letter template</h3>
      <div className="muted small">Placeholders: {PLACEHOLDERS.map((p) => `{{${p}}}`).join(" ")}</div>
      <textarea className="inp" rows={14} aria-label="Offer letter template" value={c.offerTemplate} onChange={(e) => setC({ ...c, offerTemplate: e.target.value })} />
      <h3>Welcome page</h3>
      <textarea className="inp" rows={3} aria-label="Welcome message" value={c.welcome} onChange={(e) => setC({ ...c, welcome: e.target.value })} />
      <div><label htmlFor="ob-a">Status on the joining day</label><select className="inp" id="ob-a" style={{ maxWidth: 320 }} value={c.afterJoining} onChange={(e) => setC({ ...c, afterJoining: e.target.value as OnboardingSettings["afterJoining"] })}><option value="active">Active</option><option value="probation">Probation</option></select></div>
      <div><button type="button" className="btn pri" disabled={busy} onClick={() => run(() => saveOnboardingSettings({ ...c, documents: c.documents.filter((d) => d.name.trim().length >= 2) }))}>{busy ? "Saving…" : "Save settings"}</button></div>
    </div>
  );
}

/* ───────── Candidate portal ───────── */

export function PortalRespond({ token }: { token: string }) {
  const [dec, setDec] = useState(false);
  const [note, setNote] = useState("");
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <div className="acts" style={{ flexWrap: "wrap" }}>
      <button type="button" className="btn ok" disabled={busy} onClick={() => run(() => portalRespond(token, true, ""), () => router.refresh())}>Accept offer</button>
      <button type="button" className="btn out" onClick={() => setDec(true)}>Decline</button>
      <Modal open={dec} onClose={() => setDec(false)} title="Decline the offer">
        <div className="modal-b regf"><div><label htmlFor="pd-n">Could you tell us why? <span className="req">*</span></label><textarea className="inp" id="pd-n" value={note} onChange={(e) => setNote(e.target.value)} /></div></div>
        <Foot onClose={() => setDec(false)} busy={busy} label="Decline offer" danger off={note.trim().length < 3} go={() => run(() => portalRespond(token, false, note), () => { setDec(false); router.refresh(); })} />
      </Modal>
    </div>
  );
}

export function PortalUpload({ token, index }: { token: string; index: number }) {
  const [busy, run] = useRun();
  const router = useRouter();
  return (
    <label className={`btn out sm ${busy ? "disabled" : ""}`} style={{ cursor: "pointer" }}>
      {busy ? "Uploading…" : "Upload"}
      <input type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx" onChange={(e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const fd = new FormData();
        fd.set("token", token); fd.set("index", String(index)); fd.set("file", f);
        run(() => portalUpload(fd), () => router.refresh());
        e.target.value = "";
      }} />
    </label>
  );
}
