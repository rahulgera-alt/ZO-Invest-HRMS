"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { allocatePolicy, deletePolicy, makeDefaultPolicy } from "@/app/actions/time-policy";
import { toast } from "@/components/toast";
import { plural } from "@/lib/fmt";
import { Modal } from "./modal";
import { PolicyEditor, type PolicyDraft } from "./policy-editor";

export const Pencil = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></svg>;
export const Bin = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>;

/** Searchable policy list on the left. */
export function PolicyList({ items, current, base = "/time/tracking", heading }: { base?: string; heading?: string; items: { id: number; name: string; count: number; isDefault: boolean }[]; current: number }) {
  const [q, setQ] = useState("");
  const shown = items.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <aside className="card tp-list">
      <input className="inp" type="search" placeholder="Search" aria-label="Search list" value={q} onChange={(e) => setQ(e.target.value)} />
      {heading ? <div className="tp-lh">{heading}</div> : null}
      {shown.map((p) => (
        <Link key={p.id} href={`${base}?p=${p.id}`} className={p.id === current ? "on" : ""} aria-current={p.id === current ? "true" : undefined}>
          <b>{p.name}</b><span>{plural(p.count, "employee")}{p.isDefault ? <em>DEFAULT</em> : null}</span>
        </Link>
      ))}
      {shown.length ? null : <div className="empty">Nothing matches.</div>}
    </aside>
  );
}

/** Edit / delete / make default on the selected policy. */
export function PolicyTools({ policy, isDefault, count }: { policy: PolicyDraft & { id: number }; isDefault: boolean; count: number }) {
  const router = useRouter();
  const [dlg, setDlg] = useState<"edit" | "del" | "def" | null>(null);
  const [busy, start] = useTransition();
  const close = () => setDlg(null);
  const run = (fn: (id: number) => Promise<{ ok?: string; error?: string }>, after?: () => void) => start(async () => {
    try {
      const r = await fn(policy.id);
      toast(r.error ?? r.ok ?? "Done", r.error ? "err" : "ok");
      if (!r.error) { close(); after?.(); }
    } catch { toast("Something went wrong. Try again.", "err"); }
  });
  const why = isDefault ? "The default policy can't be deleted" : count ? "Move its employees first" : "Delete policy";
  return (
    <div className="tp-tools">
      {isDefault ? null : <button type="button" className="btn out sm" onClick={() => setDlg("def")}>Make default</button>}
      <button type="button" className="iconbtn" aria-label="Edit policy" data-tip="Edit policy" onClick={() => setDlg("edit")}><Pencil /></button>
      <button type="button" className="iconbtn" aria-label={why} data-tip={why} disabled={isDefault || count > 0} onClick={() => setDlg("del")}><Bin /></button>
      {dlg === "edit" ? <PolicyEditor draft={policy} onClose={close} /> : null}
      <Modal open={dlg === "del"} onClose={close} title="Delete policy">
        <div className="modal-b">Delete <b>{policy.name}</b>? This can&apos;t be undone.</div>
        <div className="drawer-f"><button type="button" className="btn out" onClick={close}>Cancel</button><button type="button" className="btn danger" disabled={busy} onClick={() => run(deletePolicy, () => router.push("/time/tracking"))}>Delete</button></div>
      </Modal>
      <Modal open={dlg === "def"} onClose={close} title="Make default">
        <div className="modal-b">New employees, and anyone never allocated a policy, will follow <b>{policy.name}</b> from now on.</div>
        <div className="drawer-f"><button type="button" className="btn out" onClick={close}>Cancel</button><button type="button" className="btn pri" disabled={busy} onClick={() => run(makeDefaultPolicy)}>Make default</button></div>
      </Modal>
    </div>
  );
}

export type AllocRow = { id: number; name: string; title: string; code: string; dept: string; loc: string; manager: string; policyId: number; policy: string };

/** Allocation table: tick rows and update together, or use the pencil for one person. */
export function AllocationTable({ rows, policies }: { rows: AllocRow[]; policies: { id: number; name: string }[] }) {
  const [sel, setSel] = useState<number[]>([]);
  const [edit, setEdit] = useState<number[] | null>(null);
  const [pid, setPid] = useState(0);
  const [busy, start] = useTransition();
  const ids = sel.filter((id) => rows.some((r) => r.id === id)); // filters may have hidden some ticks
  const open = (list: number[]) => { setEdit(list); setPid(list.length === 1 ? rows.find((r) => r.id === list[0])?.policyId ?? 0 : 0); };
  const one = edit?.length === 1 ? rows.find((r) => r.id === edit[0]) : null;
  const save = () => start(async () => {
    try {
      const r = await allocatePolicy(edit ?? [], pid);
      toast(r.error ?? r.ok ?? "Saved", r.error ? "err" : "ok");
      if (!r.error) { setEdit(null); setSel([]); }
    } catch { toast("Couldn't update. Try again.", "err"); }
  });
  return (
    <div className="card">
      <div className="tp-bulk"><button type="button" className="btn out sm" disabled={!ids.length} onClick={() => open(ids)}>Update Time Tracking Policy{ids.length ? ` (${ids.length})` : ""}</button><span>Total: {rows.length}</span></div>
      {rows.length ? (
        <div className="scroll-x" style={{ marginTop: 0 }}>
          <table className="grid ta-table">
            <thead><tr>
              <th style={{ width: 34 }}><input type="checkbox" aria-label="Select all" checked={ids.length === rows.length} onChange={(e) => setSel(e.target.checked ? rows.map((r) => r.id) : [])} /></th>
              <th>Employee</th><th>Employee number</th><th>Department</th><th>Location</th><th>Reporting manager</th><th>Time tracking policy</th><th>Actions</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td><input type="checkbox" aria-label={`Select ${r.name}`} checked={ids.includes(r.id)} onChange={(e) => setSel(e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id))} /></td>
                <td><Link href={`/people/${r.id}`}>{r.name}</Link><small>{r.title}</small></td>
                <td>{r.code}</td><td>{r.dept || "—"}</td><td>{r.loc || "—"}</td><td>{r.manager || "—"}</td><td>{r.policy}</td>
                <td><button type="button" className="iconbtn" aria-label={`Change policy for ${r.name}`} data-tip="Change policy" onClick={() => open([r.id])}><Pencil /></button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <div className="empty">No employees match these filters.</div>}
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Update Time Tracking Policy">
        <div className="modal-b regf">
          <div className="cur">{one ? <><b style={{ color: "var(--text)" }}>{one.name}</b> · now on {one.policy}</> : `${plural(edit?.length ?? 0, "employee")} selected`}</div>
          <div><label htmlFor="al-p">New policy</label>
            <select id="al-p" className="inp" value={pid} onChange={(e) => setPid(Number(e.target.value))}><option value={0} disabled>Choose a policy</option>{policies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        </div>
        <div className="drawer-f"><button type="button" className="btn out" onClick={() => setEdit(null)}>Cancel</button><button type="button" className="btn pri" disabled={busy || !pid || one?.policyId === pid} onClick={save}>{busy ? "Saving…" : "Update"}</button></div>
      </Modal>
    </div>
  );
}
