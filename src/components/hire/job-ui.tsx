"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { bulkRestore, importFromPool, setJobState } from "@/app/actions/hire";
import { VISIBILITY } from "@/lib/hire-rules";
import { toast } from "@/components/toast";
import { Modal } from "@/components/time/modal";
import { AddCandidateButton } from "@/components/hire/hire-ui";

type Patch = Parameters<typeof setJobState>[1];
export type PoolRow = { id: number; name: string; sub: string; job: string };

/** Small dropdown that closes on an outside click, Esc, or choosing an item. */
export function Drop({ label, btn, cls, children, disabled, left }: { label: string; btn: React.ReactNode; cls: string; children: React.ReactNode; disabled?: boolean; left?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", out); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <span className="kj-drop" ref={box}>
      <button type="button" className={cls} aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>{btn}</button>
      {open ? <span className={`kj-menu ${left ? "left" : ""}`} role="menu" onClick={() => setOpen(false)}>{children}</span> : null}
    </span>
  );
}
export const Caret = () => <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="m6 9 6 6 6-6" /></svg>;

function useJobState(id: number) {
  const [busy, start] = useTransition();
  const router = useRouter();
  const go = (p: Patch) => start(async () => {
    try { const r = await setJobState(id, p); toast(r.error ?? r.ok ?? "Done", r.error ? "err" : "ok"); if (!r.error) router.refresh(); }
    catch { toast("Something went wrong. Try again.", "err"); }
  });
  return [busy, go] as const;
}

/** The coloured ONLINE / OFFLINE / CONFIDENTIAL pill beside the job title; HR can switch it. */
export function VisibilityPill({ id, value, canEdit }: { id: number; value: string; canEdit: boolean }) {
  const [busy, go] = useJobState(id);
  if (!canEdit) return <span className={`kj-vis ${value}`}>{VISIBILITY[value][0]}</span>;
  return (
    <Drop left label={`Visibility: ${VISIBILITY[value][0]}. Change`} cls={`kj-vis ${value}`} disabled={busy} btn={<>{VISIBILITY[value][0]} <Caret /></>}>
      {(["online", "offline", "confidential"] as const).map((k) => <button key={k} type="button" role="menuitem" className={k === value ? "on" : ""} onClick={() => go({ visibility: k })}>{VISIBILITY[k][0]}</button>)}
    </Drop>
  );
}

/** Eye and share icons for the public job page; they need the job to be Online. */
export function CareerLinks({ id, online }: { id: number; online: boolean }) {
  const off = () => toast("Set the job to Online to open or share its career page.", "err");
  const share = async () => {
    if (!online) return off();
    try { await navigator.clipboard.writeText(`${location.origin}/careers/${id}`); toast("Career page link copied.", "ok"); } catch { toast("Couldn't copy the link.", "err"); }
  };
  return (
    <>
      <button type="button" className="kj-ico" aria-label="View career page" data-tip="View career page" onClick={() => (online ? window.open(`/careers/${id}`, "_blank", "noopener") : off())}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg></button>
      <button type="button" className="kj-ico" aria-label="Copy career page link" data-tip="Copy career page link" onClick={share}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="6" cy="12" r="2.6" /><circle cx="18" cy="5.5" r="2.6" /><circle cx="18" cy="18.5" r="2.6" /><path d="m8.4 10.8 7.2-4M8.4 13.2l7.2 4" /></svg></button>
    </>
  );
}

/** The ••• menu: edit, priority, job status, activity. */
export function JobMore({ id, status, priority }: { id: number; status: string; priority: boolean }) {
  const [busy, go] = useJobState(id);
  return (
    <Drop label="More job actions" cls="kj-more" disabled={busy} btn={<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>}>
      <Link role="menuitem" href={`/hire/jobs/${id}/edit`}>Edit job</Link>
      <button type="button" role="menuitem" onClick={() => go({ priority: !priority })}>{priority ? "Remove priority" : "Mark as priority"}</button>
      {status === "open" ? <button type="button" role="menuitem" onClick={() => go({ status: "on_hold" })}>Put on hold</button> : null}
      {status === "on_hold" || status === "closed" ? <button type="button" role="menuitem" onClick={() => go({ status: "open" })}>Reopen job</button> : null}
      {status === "open" || status === "on_hold" ? <button type="button" role="menuitem" onClick={() => { if (confirm("Close this job? An approved requisition linked to it closes too.")) go({ status: "closed" }); }}>Close job</button> : null}
      <Link role="menuitem" href={`/hire/jobs/${id}?tab=activity`}>Activity</Link>
    </Drop>
  );
}

function PoolModal({ jobId, pool, open, onClose }: { jobId: number; pool: PoolRow[]; open: boolean; onClose: () => void }) {
  const [sel, setSel] = useState<number[]>([]);
  const [q, setQ] = useState("");
  const [busy, start] = useTransition();
  const router = useRouter();
  const rows = pool.filter((p) => `${p.name} ${p.sub} ${p.job}`.toLowerCase().includes(q.trim().toLowerCase()));
  const go = () => start(async () => {
    try { const r = await importFromPool(jobId, sel); toast(r.error ?? r.ok ?? "Done", r.error ? "err" : "ok"); if (!r.error) { setSel([]); onClose(); router.refresh(); } }
    catch { toast("Something went wrong. Try again.", "err"); }
  });
  return (
    <Modal open={open} onClose={onClose} title="Import from talent pool" sub="They join this job in its first stage. Their earlier application stays as it is." wide>
      <div className="modal-b">
        {pool.length ? <input className="inp" type="search" aria-label="Search the talent pool" placeholder="Search name, title or job" value={q} onChange={(e) => setQ(e.target.value)} /> : null}
        <ul className="kj-pool">{rows.map((p) => <li key={p.id}><label><input type="checkbox" checked={sel.includes(p.id)} onChange={(e) => setSel(e.target.checked ? [...sel, p.id] : sel.filter((x) => x !== p.id))} /><span><b>{p.name}</b><small>{p.sub} · from {p.job}</small></span></label></li>)}</ul>
        {!rows.length ? <p className="empty">{pool.length ? "No one matches." : "No one in the talent pool can be added to this job. Use “Add to Talent Pool” on a candidate to save them here."}</p> : null}
      </div>
      <div className="drawer-f"><button type="button" className="btn out" onClick={onClose}>Cancel</button><button type="button" className="btn pri" disabled={busy || !sel.length} onClick={go}>{busy ? "Importing…" : `Import${sel.length ? ` (${sel.length})` : ""}`}</button></div>
    </Modal>
  );
}

/** + Add Candidate with its arrow menu; `empty` also shows Import from talent pool as its own button (Keka's empty stage). */
export function AddSplit({ jobId, sources, pool, empty }: { jobId: number; sources: string[]; pool: PoolRow[]; empty?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <span className="kj-split"><AddCandidateButton jobId={jobId} sources={sources} label={empty ? "Add candidate" : "+ Add Candidate"} />
        <Drop label="More ways to add candidates" cls="btn pri kj-car" btn={<Caret />}><button type="button" role="menuitem" onClick={() => setOpen(true)}>Import from talent pool</button></Drop></span>
      {empty ? <button type="button" className="btn kj-outl" onClick={() => setOpen(true)}>Import from talent pool</button> : null}
      <PoolModal jobId={jobId} pool={pool} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** All Candidates ▾ : everyone on the job, or only those you own. */
export function CandidateScope({ all, mine, isMine }: { all: string; mine: string; isMine: boolean }) {
  return (
    <span className="kj-scope">{isMine ? "My Candidates" : "All Candidates"}
      <Drop left label="Choose which candidates to show" cls="kj-scb" btn={<Caret />}><Link role="menuitem" href={all} className={isMine ? "" : "on"}>All Candidates</Link><Link role="menuitem" href={mine} className={isMine ? "on" : ""}>My Candidates</Link></Drop></span>
  );
}

export function PublishOptions({ id, visibility, internal, canEdit }: { id: number; visibility: string; internal: boolean; canEdit: boolean }) {
  const [busy, go] = useJobState(id);
  const conf = visibility === "confidential";
  return (
    <section className="card kj-pub">
      <label><span><b>Career site</b><small>{conf ? "Confidential jobs are never published." : "Anyone with the link can see the job and apply."}</small></span><input type="checkbox" checked={visibility === "online"} disabled={busy || !canEdit || conf} onChange={(e) => go({ visibility: e.target.checked ? "online" : "offline" })} /></label>
      <label><span><b>Internal jobs and referrals</b><small>{conf ? "Confidential jobs are hidden from employees." : "Employees see it under Internal jobs and can refer people."}</small></span><input type="checkbox" checked={internal && !conf} disabled={busy || !canEdit || conf} onChange={(e) => go({ internal: e.target.checked })} /></label>
    </section>
  );
}

export type ArchRow = { id: number; name: string; email: string; phone: string; job: string; reason: string; at: string; pool: boolean };
/** Archived candidates with bulk Rollback. */
export function ArchivedList({ rows }: { rows: ArchRow[] }) {
  const [sel, setSel] = useState<number[]>([]);
  const [busy, start] = useTransition();
  const router = useRouter();
  const back = (ids: number[]) => start(async () => {
    try { const r = await bulkRestore(ids); toast(r.error ?? r.ok ?? "Done", r.error ? "err" : "ok"); if (!r.error) { setSel([]); router.refresh(); } }
    catch { toast("Something went wrong. Try again.", "err"); }
  });
  return (
    <>
      <div className="kq-act"><button type="button" className="btn pri sm" disabled={busy || !sel.length} onClick={() => back(sel)}>Rollback{sel.length ? ` (${sel.length})` : ""}</button></div>
      <div className="scroll-x"><table className="grid"><thead><tr><th><input type="checkbox" aria-label="Select all" checked={rows.length > 0 && sel.length === rows.length} onChange={(e) => setSel(e.target.checked ? rows.map((r) => r.id) : [])} /></th><th>Candidate name</th><th>Archived from</th><th>Archived reason</th><th>Archived on</th><th>Contact</th><th>Actions</th></tr></thead><tbody>
        {rows.map((r) => <tr key={r.id}><td><input type="checkbox" aria-label={`Select ${r.name}`} checked={sel.includes(r.id)} onChange={(e) => setSel(e.target.checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} /></td>
          <td><Link href={`/hire/candidates/${r.id}`}>{r.name}</Link>{r.pool ? <div><span className="pill pri sm">Talent Pool</span></div> : null}</td><td>{r.job}</td><td>{r.reason}</td><td>{r.at}</td><td>{r.email}<div className="muted small">{r.phone}</div></td>
          <td><button type="button" className="btn out sm" disabled={busy} onClick={() => back([r.id])}>Rollback</button></td></tr>)}
        {!rows.length ? <tr><td colSpan={7} className="empty kq-none">No records found</td></tr> : null}
      </tbody></table></div>
    </>
  );
}
