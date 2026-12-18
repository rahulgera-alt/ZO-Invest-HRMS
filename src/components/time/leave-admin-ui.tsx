"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { importOpening, saveLeaveType, type OpeningCheck, type OpeningRow } from "@/app/actions/leave-admin";
import { addLeaveAdjustment } from "@/app/actions/time-admin";
import { LEAVE_KINDS, kindLabel, type LeaveKind } from "@/lib/leave-plan-rules";
import { n2, plural } from "@/lib/fmt";
import { toast } from "@/components/toast";
import { Modal } from "./modal";
import { Check } from "./policy-editor";
import { Pencil } from "./policy-ui";

/* ───────── Leave Types ───────── */

export type TypeRow = { id: number | null; name: string; code: string; kind: LeaveKind; policy: string; active: boolean; plans: string[] };
const Eye = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;

function TypeForm({ row, onClose }: { row: TypeRow; onClose: () => void }) {
  const [c, setC] = useState(row);
  const [err, setErr] = useState("");
  const [busy, start] = useTransition();
  const up = (p: Partial<TypeRow>) => setC((x) => ({ ...x, ...p }));
  const locked = !!row.id && row.plans.length > 0;
  const save = () => start(async () => {
    setErr("");
    try {
      const r = await saveLeaveType({ id: c.id, name: c.name, code: c.code, kind: c.kind, policy: c.policy, active: c.active });
      if (r.error) setErr(r.error); else { toast(r.ok ?? "Saved"); onClose(); }
    } catch { setErr("Couldn't save. Try again."); }
  });
  return (
    <Modal open onClose={onClose} title={row.id ? `Edit ${row.name}` : "Add leave type"}>
      <div className="modal-b regf">
        <fieldset className="lp-kinds" disabled={locked}><legend>Category{locked ? " (fixed while the leave type is in a plan)" : ""}</legend>
          {LEAVE_KINDS.map((k) => <label key={k.value} className={c.kind === k.value ? "on" : ""}><input type="radio" name="lt-k" checked={c.kind === k.value} onChange={() => up({ kind: k.value })} /><span>{k.label}<small>{k.hint}</small></span></label>)}
        </fieldset>
        <div className="row2">
          <div><label htmlFor="lt-n">Name <span className="req">*</span></label><input className="inp" id="lt-n" maxLength={60} value={c.name} onChange={(e) => up({ name: e.target.value })} placeholder="e.g. Sick Leave" /></div>
          <div><label htmlFor="lt-c">Short code <span className="req">*</span></label><input className="inp" id="lt-c" maxLength={6} value={c.code} onChange={(e) => up({ code: e.target.value.toUpperCase() })} placeholder="e.g. SL" /></div>
        </div>
        <div><label htmlFor="lt-p">Description employees can see</label><textarea className="inp" id="lt-p" rows={4} maxLength={5000} value={c.policy} onChange={(e) => up({ policy: e.target.value })} /></div>
        {row.id ? <Check on={c.active} set={(active) => up({ active })} title="Active" hint="Off: hidden from employees in every plan. Past leave stays on record." /> : null}
        <div className={`err ${err ? "show" : ""}`} role="alert">{err}</div>
      </div>
      <div className="drawer-f"><button type="button" className="btn out" onClick={onClose}>Cancel</button><button type="button" className="btn pri" disabled={busy || c.name.trim().length < 2 || !c.code.trim()} onClick={save}>{busy ? "Saving…" : "Save"}</button></div>
    </Modal>
  );
}

export function AddLeaveType() {
  const [open, setOpen] = useState(false);
  return (<><button type="button" className="btn pri" onClick={() => setOpen(true)}>+ Add Leave Type</button>{open ? <TypeForm row={{ id: null, name: "", code: "", kind: "regular", policy: "", active: true, plans: [] }} onClose={() => setOpen(false)} /> : null}</>);
}

export function LeaveTypesTable({ rows }: { rows: TypeRow[] }) {
  const [q, setQ] = useState("");
  const [view, setView] = useState<TypeRow | null>(null);
  const [edit, setEdit] = useState<TypeRow | null>(null);
  const shown = rows.filter((r) => `${r.name} ${r.code}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="card">
      <div className="lp-bar"><input className="inp" type="search" placeholder="Search" aria-label="Search leave types" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {shown.length ? (
        <div className="scroll-x" style={{ marginTop: 0 }}>
          <table className="grid ta-table">
            <thead><tr><th>Name</th><th>Type</th><th>Is paid</th><th>Code</th><th>Actions</th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id}><td>{r.name}{r.active ? null : <small>Inactive</small>}</td><td>{kindLabel(r.kind)}</td><td>{r.kind === "unpaid" ? "Unpaid" : "Paid"}</td><td>{r.code}</td>
                <td><div className="acts-ic lp-ic"><button type="button" className="iconbtn" aria-label={`View ${r.name}`} data-tip="View" onClick={() => setView(r)}><Eye /></button><button type="button" className="iconbtn" aria-label={`Edit ${r.name}`} data-tip="Edit" onClick={() => setEdit(r)}><Pencil /></button></div></td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : <div className="empty">No leave type matches.</div>}
      <Modal open={!!view} onClose={() => setView(null)} title={view?.name} sub={view?.code}>
        <div className="modal-b lp-view">{view ? <dl><dt>Category</dt><dd>{kindLabel(view.kind)}</dd><dt>Paid</dt><dd>{view.kind === "unpaid" ? "Unpaid" : "Paid"}</dd><dt>Leave plans</dt><dd>{view.plans.length ? view.plans.join(", ") : "Not in any plan yet"}</dd><dt>Description</dt><dd style={{ whiteSpace: "pre-wrap" }}>{view.policy || "None"}</dd></dl> : null}</div>
      </Modal>
      {edit ? <TypeForm row={edit} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

/* ───────── Leave Balances ───────── */

export type BalCell = { typeId: number; available: number | null; tip: string };
export type BalRow = { id: number; name: string; code: string; dept: string; plan: string; cells: BalCell[] };

export function BalancesTable({ rows, types }: { rows: BalRow[]; types: { id: number; name: string }[] }) {
  const [who, setWho] = useState<BalRow | null>(null);
  const [type, setType] = useState(0);
  const [sign, setSign] = useState<1 | -1>(1);
  const [days, setDays] = useState("");
  const [reason, setReason] = useState("");
  const [busy, start] = useTransition();
  const open = (r: BalRow) => { setWho(r); setType(r.cells.find((c) => c.available != null)?.typeId ?? 0); setSign(1); setDays(""); setReason(""); };
  const cur = who?.cells.find((c) => c.typeId === type)?.available;
  const save = () => start(async () => {
    const fd = new FormData();
    fd.set("employeeId", String(who?.id)); fd.set("leaveTypeId", String(type)); fd.set("days", String(sign * Number(days))); fd.set("reason", reason);
    try { const r = await addLeaveAdjustment(undefined, fd); toast(r?.error ?? r?.ok ?? "Saved", r?.error ? "err" : "ok"); if (!r?.error) setWho(null); }
    catch { toast("Couldn't save. Try again.", "err"); }
  });
  return (
    <div className="card">
      <div className="lv-bar"><span className="muted">Available days today, after pending requests · Total: {rows.length}</span></div>
      {rows.length ? (
        <div className="scroll-x" style={{ marginTop: 0 }}>
          <table className="grid ta-table">
            <thead><tr><th>Employee</th><th>Employee number</th><th>Leave plan</th>{types.map((x) => <th key={x.id}>{x.name}</th>)}<th>Actions</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}><td><Link href={`/me/leave?emp=${r.id}`}>{r.name}</Link><small>{r.dept}</small></td><td>{r.code}</td><td>{r.plan}</td>
                {types.map((x) => { const c = r.cells.find((y) => y.typeId === x.id); return <td key={x.id} className={c?.available != null && c.available < 0 ? "neg" : ""}>{c ? <span data-tip={c.tip}>{c.available == null ? "∞" : n2(c.available)}</span> : <span className="muted">—</span>}</td>; })}
                <td><button type="button" className="iconbtn" aria-label={`Adjust balance for ${r.name}`} data-tip="Adjust balance" onClick={() => open(r)}><Pencil /></button></td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : <div className="empty">No employees match these filters.</div>}
      <Modal open={!!who} onClose={() => setWho(null)} title="Adjust leave balance" sub={who?.name}>
        <div className="modal-b regf">
          <div className="row2">
            <div><label htmlFor="lb-t">Leave type</label><select id="lb-t" className="inp" value={type} onChange={(e) => setType(Number(e.target.value))}>{who?.cells.filter((c) => c.available != null).map((c) => <option key={c.typeId} value={c.typeId}>{types.find((x) => x.id === c.typeId)?.name}</option>)}</select></div>
            <div><label htmlFor="lb-s">Change</label><select id="lb-s" className="inp" value={sign} onChange={(e) => setSign(Number(e.target.value) as 1 | -1)}><option value={1}>Add days</option><option value={-1}>Deduct days</option></select></div>
          </div>
          <div><label htmlFor="lb-d">Days <span className="req">*</span></label><input id="lb-d" className="inp" type="number" min={0} max={60} step={0.5} value={days} onChange={(e) => setDays(e.target.value)} /></div>
          {cur != null && Number(days) > 0 ? <div className="cur">New balance: <b style={{ color: "var(--text)" }}>{n2(cur + sign * Number(days))}</b> (now {n2(cur)})</div> : null}
          <div><label htmlFor="lb-r">Reason <span className="req">*</span></label><textarea id="lb-r" className="inp" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Shown to the employee in their balance history" /></div>
        </div>
        <div className="drawer-f"><button type="button" className="btn out" onClick={() => setWho(null)}>Cancel</button><button type="button" className="btn pri" disabled={busy || !type || !(Number(days) > 0) || reason.trim().length < 3} onClick={save}>{busy ? "Saving…" : "Save"}</button></div>
      </Modal>
    </div>
  );
}

/* ───────── Initial Adjustments ───────── */

const HEAD = "Employee number,Leave code,Days,As of date (YYYY-MM-DD),Note";
/** Reads comma or tab separated rows (so a copy from Sheets works too); anything after the 4th column is the note. */
function parse(text: string): OpeningRow[] {
  return text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^"?employee number/i.test(l)).map((l) => {
    const sep = l.includes("\t") ? "\t" : ",";
    const c = l.split(sep).map((x) => x.trim().replace(/^"|"$/g, ""));
    return { code: c[0] ?? "", type: c[1] ?? "", days: c[2] ?? "", date: c[3] ?? "", note: c.slice(4).join(`${sep} `).trim() };
  });
}

export function OpeningImport({ template }: { template: string[] }) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<OpeningRow[]>([]);
  const [checks, setChecks] = useState<OpeningCheck[] | null>(null);
  const [busy, start] = useTransition();
  const wrong = checks?.filter((c) => c.error).length ?? 0;
  const go = (commit: boolean) => start(async () => {
    const list = commit ? rows : parse(text);
    if (!list.length) { toast("Add at least one row first.", "err"); return; }
    try {
      const r = await importOpening(list, commit);
      if (r.error) toast(r.error, "err");
      if (commit && r.ok) { toast(r.ok); setText(""); setRows([]); setChecks(null); return; }
      setRows(list); setChecks(r.checks ?? null);
    } catch { toast("Couldn't check the rows. Try again.", "err"); }
  });
  return (
    <section className="card lp-imp">
      <h3>Import opening balances</h3>
      <p className="muted">Use this once, when moving people from another system. The days are added on top of what their leave plan credits, so enter only the difference. Use a minus sign to take days off.</p>
      <div className="lp-imp-a">
        <a className="btn out sm" download="opening-leave-balances.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent([HEAD, ...template].join("\n"))}`}>Download template</a>
        <label className="btn out sm">Choose CSV file<input type="file" accept=".csv,text/csv,text/plain" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setText(await f.text()); setChecks(null); } }} /></label>
        <span className="muted">or paste rows below</span>
      </div>
      <textarea className="inp" rows={6} spellCheck={false} aria-label="Opening balance rows" placeholder={`${HEAD}\nZOI-0002,EL,3,2026-12-01,Balance from old system`} value={text} onChange={(e) => { setText(e.target.value); setChecks(null); }} />
      {checks ? (
        <div className="scroll-x"><table className="grid"><thead><tr><th>Employee</th><th>Leave type</th><th>Days</th><th>As of</th><th>Check</th></tr></thead>
          <tbody>{checks.map((c, i) => <tr key={i}><td>{c.name}</td><td>{c.typeName}</td><td>{rows[i]?.days}</td><td>{rows[i]?.date || "Today"}</td><td className={c.error ? "lp-no" : "lp-yes"}>{c.error || "Ready"}</td></tr>)}</tbody></table></div>
      ) : null}
      <div className="lp-imp-f">
        {checks && !wrong ? <button type="button" className="btn pri" disabled={busy} onClick={() => go(true)}>{busy ? "Importing…" : `Import ${plural(checks.length, "row")}`}</button>
          : <button type="button" className="btn pri" disabled={busy || !text.trim()} onClick={() => go(false)}>{busy ? "Checking…" : "Check rows"}</button>}
        {wrong ? <span className="lp-no">{plural(wrong, "row")} to fix. Edit above and check again.</span> : null}
      </div>
    </section>
  );
}
