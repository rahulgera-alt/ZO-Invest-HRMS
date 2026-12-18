"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addPlanType, assignLeavePlan, deleteLeavePlan, finalizeYearEnd, makeDefaultLeavePlan, removePlanType, saveLeavePlan, setupPlanType } from "@/app/actions/leave-admin";
import { ACCRUAL_LABEL, accrualsFor, hasYearEnd, quotaText, yearEndText, type Accrual, type YearEnd } from "@/lib/leave-plan-rules";
import type { YearEndRow } from "@/lib/leave-year-end";
import { n2, plural } from "@/lib/fmt";
import { toast } from "@/components/toast";
import { Modal } from "./modal";
import { Check } from "./policy-editor";
import { Bin, Pencil } from "./policy-ui";

type Res = { ok?: string; error?: string; id?: number };
/** Runs a server action, shows its message, and calls `after` only when it worked. */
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

function PlanForm({ plan, onClose }: { plan: { id: number | null; name: string; description: string }; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(plan.name);
  const [description, setDescription] = useState(plan.description);
  const [busy, run] = useRun();
  return (
    <Modal open onClose={onClose} title={plan.id ? "Edit leave plan" : "Add leave plan"}>
      <div className="modal-b regf">
        <div><label htmlFor="lp-n">Plan name <span className="req">*</span></label><input className="inp" id="lp-n" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Leave Plan - Interns" /></div>
        <div><label htmlFor="lp-d">Description</label><textarea className="inp" id="lp-d" maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Who this plan is for" /></div>
        <div className="muted" style={{ fontSize: 12 }}>Leave year: Jan – Dec</div>
      </div>
      <div className="drawer-f"><button type="button" className="btn out" onClick={onClose}>Cancel</button>
        <button type="button" className="btn pri" disabled={busy || name.trim().length < 2} onClick={() => run(() => saveLeavePlan({ id: plan.id, name, description }), (r) => { onClose(); if (!plan.id && r.id) router.push(`/time/leave?p=${r.id}`); })}>{busy ? "Saving…" : "Save"}</button></div>
    </Modal>
  );
}

export function AddLeavePlan() {
  const [open, setOpen] = useState(false);
  return (<><button type="button" className="btn out" onClick={() => setOpen(true)}>+ Add leave plan</button>{open ? <PlanForm plan={{ id: null, name: "", description: "" }} onClose={() => setOpen(false)} /> : null}</>);
}

export function LeavePlanTools({ plan, isDefault, count }: { plan: { id: number; name: string; description: string }; isDefault: boolean; count: number }) {
  const router = useRouter();
  const [dlg, setDlg] = useState<"edit" | "del" | "def" | null>(null);
  const [busy, run] = useRun();
  const close = () => setDlg(null);
  const why = isDefault ? "The default plan can't be deleted" : count ? "Move its employees first" : "Delete plan";
  return (
    <div className="tp-tools">
      {isDefault ? null : <button type="button" className="btn out sm" onClick={() => setDlg("def")}>Make default</button>}
      <button type="button" className="iconbtn" aria-label="Edit plan" data-tip="Edit plan" onClick={() => setDlg("edit")}><Pencil /></button>
      <button type="button" className="iconbtn" aria-label={why} data-tip={why} disabled={isDefault || count > 0} onClick={() => setDlg("del")}><Bin /></button>
      {dlg === "edit" ? <PlanForm plan={plan} onClose={close} /> : null}
      <Modal open={dlg === "del"} onClose={close} title="Delete leave plan">
        <div className="modal-b">Delete <b>{plan.name}</b>? This can&apos;t be undone.</div>
        <div className="drawer-f"><button type="button" className="btn out" onClick={close}>Cancel</button><button type="button" className="btn danger" disabled={busy} onClick={() => run(() => deleteLeavePlan(plan.id), () => { close(); router.push("/time/leave"); })}>Delete</button></div>
      </Modal>
      <Modal open={dlg === "def"} onClose={close} title="Make default">
        <div className="modal-b">New employees, and anyone never assigned a plan, will follow <b>{plan.name}</b>. Their balances will be recalculated with its quotas.</div>
        <div className="drawer-f"><button type="button" className="btn out" onClick={close}>Cancel</button><button type="button" className="btn pri" disabled={busy} onClick={() => run(() => makeDefaultLeavePlan(plan.id), close)}>Make default</button></div>
      </Modal>
    </div>
  );
}

export type PlanTypeRow = {
  id: number; name: string; code: string; kind: string; active: boolean; configured: boolean; accrual: Accrual; quota: number; deductsAbsence: boolean; sandwich: boolean;
  allowHalfDay: boolean; allowNegative: boolean; requiresApproval: boolean; yearEnd: YearEnd; yearEndCap: number | null;
};

function Setup({ row, people, onClose }: { row: PlanTypeRow; people: number; onClose: () => void }) {
  const [c, setC] = useState(row);
  const [quota, setQuota] = useState(row.quota ? String(row.quota) : "");
  const [cap, setCap] = useState(row.yearEndCap == null ? "" : String(row.yearEndCap));
  const [busy, run] = useRun();
  const up = (p: Partial<PlanTypeRow>) => setC((x) => ({ ...x, ...p }));
  const counted = hasYearEnd(c.accrual);
  const capOn = c.yearEndCap != null;
  const ok = (!counted || Number(quota) > 0) && (!counted || c.yearEnd === "reset" || !capOn || cap.trim() !== "");
  const recalc = row.configured && people > 0 && counted && (c.accrual !== row.accrual || Number(quota) !== row.quota);
  return (
    <Modal open onClose={onClose} title={`${row.configured ? "Edit" : "Set up"} ${row.name}`} wide>
      <div className="modal-b regf lp-set">
        <section>
          <h5>Quota</h5>
          {accrualsFor(row.kind).map((a) => <label key={a} className="lp-r"><input type="radio" name="lp-acc" checked={c.accrual === a} onChange={() => up({ accrual: a })} /> {ACCRUAL_LABEL[a]}</label>)}
          {counted ? (
            <div className="lp-in"><input className="inp" type="number" min={0} max={c.accrual === "monthly_upfront" ? 31 : 366} step={0.25} aria-label="Days" value={quota} onChange={(e) => setQuota(e.target.value)} /> days {c.accrual === "monthly_upfront" ? `a month${Number(quota) > 0 ? ` = ${n2(Number(quota) * 12)} a year` : ""}` : "a year"}</div>
          ) : null}
          {c.accrual === "monthly_upfront" ? <p className="muted">Credited on the 1st of each month. The joining month is prorated.</p> : c.accrual === "annual_fixed" ? <p className="muted">Available in full from 1 January, or from the date of joining.</p> : null}
        </section>
        <section>
          <h5>Applying for this leave</h5>
          <Check on={c.requiresApproval} set={(requiresApproval) => up({ requiresApproval })} title="Needs the manager's approval" hint="Off: the leave is recorded as soon as it is applied" />
          <Check on={c.allowHalfDay} set={(allowHalfDay) => up({ allowHalfDay })} title="Allow half days" />
          <Check on={c.sandwich} set={(sandwich) => up({ sandwich })} title="Count weekly offs and holidays inside the leave" hint="Friday to Monday counts as 4 days" />
          {c.accrual === "unlimited" ? null : <Check on={c.allowNegative} set={(allowNegative) => up({ allowNegative })} title="Allow applying beyond the balance" />}
          {counted ? <Check on={c.deductsAbsence} set={(deductsAbsence) => up({ deductsAbsence })} title="Deduct absent days from this leave" hint="Only one leave type per plan can do this" /> : null}
        </section>
        {counted ? (
          <section>
            <h5>End of year processing</h5>
            <label className="lp-r"><input type="radio" name="lp-ye" checked={c.yearEnd === "reset"} onChange={() => up({ yearEnd: "reset" })} /> Reset to zero</label>
            <label className="lp-r"><input type="radio" name="lp-ye" checked={c.yearEnd === "carry"} onChange={() => up({ yearEnd: "carry" })} /> Carry forward to the next year</label>
            <label className="lp-r"><input type="radio" name="lp-ye" checked={c.yearEnd === "encash"} onChange={() => up({ yearEnd: "encash" })} /> Encash (pay out)</label>
            {c.yearEnd !== "reset" ? (
              <Check on={capOn} set={(on) => up({ yearEndCap: on ? 0 : null })} title={`Limit the days ${c.yearEnd === "carry" ? "carried forward" : "encashed"}`}>
                <div className="lp-in">Up to <input className="inp" type="number" min={0} max={366} step={0.5} aria-label="Most days" value={cap} onChange={(e) => setCap(e.target.value)} /> days. The rest lapses.</div>
              </Check>
            ) : null}
          </section>
        ) : null}
        {recalc ? <div className="alert warn" style={{ margin: 0 }}>Balances are worked out from each person&apos;s date of joining, so this new quota also changes days already credited to the {plural(people, "employee")} on this plan.</div> : null}
      </div>
      <div className="drawer-f"><button type="button" className="btn out" onClick={onClose}>Cancel</button>
        <button type="button" className="btn pri" disabled={busy || !ok} onClick={() => run(() => setupPlanType({
          id: c.id, accrual: c.accrual, quota: counted ? Number(quota) : 0, deductsAbsence: counted && c.deductsAbsence, sandwich: c.sandwich, allowHalfDay: c.allowHalfDay, allowNegative: c.allowNegative,
          requiresApproval: c.requiresApproval, yearEnd: c.yearEnd, yearEndCap: capOn && cap.trim() !== "" ? Number(cap) : null,
        }), onClose)}>{busy ? "Saving…" : "Save"}</button></div>
    </Modal>
  );
}

/** Configuration tab: the leave types in a plan with quota and year-end rule. */
export function PlanTypes({ planId, rows, available, people }: { planId: number; rows: PlanTypeRow[]; available: { id: number; name: string; code: string }[]; people: number }) {
  const [dlg, setDlg] = useState<{ kind: "add" } | { kind: "set" | "del"; row: PlanTypeRow } | null>(null);
  const [pick, setPick] = useState(0);
  const [busy, run] = useRun();
  const close = () => setDlg(null);
  return (
    <>
      <div className="lp-bar"><button type="button" className="btn pri sm" onClick={() => { setPick(0); setDlg({ kind: "add" }); }}>+ Add leave type</button></div>
      {rows.length ? (
        <div className="scroll-x" style={{ marginTop: 0 }}>
          <table className="grid ta-table">
            <thead><tr><th>Leave type</th><th>Quota</th><th>End of year processing</th><th>Action</th><th aria-label="Remove" /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}<small>{r.code}{r.active ? "" : " · Inactive, hidden from employees"}</small></td>
                <td>{r.configured ? quotaText(r.accrual, r.quota) : <span className="lp-no">Not Setup</span>}</td>
                <td>{r.configured ? yearEndText(r.accrual, r.yearEnd, r.yearEndCap) : <span className="lp-no">Not Setup</span>}</td>
                <td>{r.configured ? <button type="button" className="lp-link" onClick={() => setDlg({ kind: "set", row: r })}>View</button> : <button type="button" className="btn out sm" onClick={() => setDlg({ kind: "set", row: r })}>Setup</button>}</td>
                <td><button type="button" className="iconbtn" aria-label={`Remove ${r.name}`} data-tip="Remove from plan" onClick={() => setDlg({ kind: "del", row: r })}><Bin /></button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <div className="empty">No leave types yet. Add one to start.</div>}
      {dlg?.kind === "set" ? <Setup row={dlg.row} people={people} onClose={close} /> : null}
      <Modal open={dlg?.kind === "add"} onClose={close} title="Add leave type">
        <div className="modal-b regf">{available.length ? (
          <div><label htmlFor="lp-t">Leave type</label><select id="lp-t" className="inp" value={pick} onChange={(e) => setPick(Number(e.target.value))}><option value={0} disabled>Choose a leave type</option>{available.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.code})</option>)}</select></div>
        ) : <div className="cur">Every leave type is already in this plan. Create a new one under Leave Types first.</div>}</div>
        <div className="drawer-f"><button type="button" className="btn out" onClick={close}>Cancel</button><button type="button" className="btn pri" disabled={busy || !pick} onClick={() => run(() => addPlanType(planId, pick), close)}>{busy ? "Adding…" : "Add"}</button></div>
      </Modal>
      <Modal open={dlg?.kind === "del"} onClose={close} title="Remove leave type">
        <div className="modal-b">Remove <b>{dlg?.kind === "del" ? dlg.row.name : ""}</b> from this plan? Employees on the plan will no longer see it.</div>
        <div className="drawer-f"><button type="button" className="btn out" onClick={close}>Cancel</button><button type="button" className="btn danger" disabled={busy} onClick={() => { if (dlg?.kind === "del") run(() => removePlanType(dlg.row.id), close); }}>Remove</button></div>
      </Modal>
    </>
  );
}

/** Employees tab button: move people onto this plan. */
export function AssignPeople({ planId, planName, others }: { planId: number; planName: string; others: { id: number; name: string; code: string; plan: string }[] }) {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<number[]>([]);
  const [busy, run] = useRun();
  const close = () => { setOpen(false); setSel([]); };
  return (
    <>
      <button type="button" className="btn pri sm" onClick={() => setOpen(true)}>+ Assign employees</button>
      <Modal open={open} onClose={close} title="Assign employees" sub={planName}>
        <div className="modal-b regf">
          {others.length ? <>
            <div className="cur">Balances are recalculated with this plan&apos;s quotas from the date of joining. Leave types that aren&apos;t in this plan disappear from the employee&apos;s balances; leave already taken stays on record.</div>
            <div className="lp-pick">{others.map((e) => <label key={e.id}><input type="checkbox" checked={sel.includes(e.id)} onChange={(x) => setSel(x.target.checked ? [...sel, e.id] : sel.filter((i) => i !== e.id))} /><span>{e.name}<small>{e.code} · now on {e.plan}</small></span></label>)}</div>
          </> : <div className="cur">Everyone is already on this plan.</div>}
        </div>
        <div className="drawer-f"><button type="button" className="btn out" onClick={close}>Cancel</button><button type="button" className="btn pri" disabled={busy || !sel.length} onClick={() => run(() => assignLeavePlan(sel, planId), close)}>{busy ? "Saving…" : `Assign${sel.length ? ` ${sel.length}` : ""}`}</button></div>
      </Modal>
    </>
  );
}

/** Year End Processing tab: review (and edit) what each person carries forward or gets encashed, then finalize. */
export function YearEndReview({ planId, year, rows, waiting, ended, noDoj }: { planId: number; year: number; rows: YearEndRow[]; waiting: number; ended: boolean; noDoj: string[] }) {
  const key = (r: YearEndRow) => `${r.employeeId}:${r.leaveTypeId}`;
  const [edits, setEdits] = useState<Record<string, { carried?: string; encashed?: string }>>({});
  const [ask, setAsk] = useState(false);
  const [busy, run] = useRun();
  const val = (r: YearEndRow) => { const e = edits[key(r)]; return { carried: e?.carried ?? n2(r.carried), encashed: e?.encashed ?? n2(r.encashed) }; };
  const todo = rows.filter((r) => !r.done);
  const lapse = (r: YearEndRow) => { const v = val(r); return Math.round((Math.max(0, r.closing) - Number(v.carried) - Number(v.encashed)) * 100) / 100; };
  const wrong = todo.some((r) => { const v = val(r); return lapse(r) < 0 || Number(v.carried) < 0 || Number(v.encashed) < 0 || v.carried.trim() === "" || v.encashed.trim() === ""; });
  const edit = ended && !waiting;
  const field = (r: YearEndRow, k: "carried" | "encashed") => r.done || !edit ? n2(r[k])
    : <input className="inp lp-n" type="number" min={0} step={0.25} aria-label={`${k === "carried" ? "Carry forward" : "Encash"}: ${r.name}, ${r.type}`} value={val(r)[k]} onChange={(e) => setEdits((x) => ({ ...x, [key(r)]: { ...x[key(r)], [k]: e.target.value } }))} />;
  return (
    <>
      <div className="lp-ye">
        <div>
          <b>{todo.length === 0 && rows.length ? `${year} is processed` : ended ? `Review ${year} closing balances` : `${year} preview`}</b>
          <span className="muted">{todo.length === 0 && rows.length ? "The new year's balances already include these results." : ended ? "Change any figure if needed, then finalize. Whatever isn't carried forward or encashed lapses." : `Balances on 31 December as they stand today. You can finalize from 1 January ${year + 1}.`}</span>
        </div>
        {ended && todo.length ? <button type="button" className="btn pri sm" disabled={!!waiting || wrong} onClick={() => setAsk(true)}>Finalize {year}</button> : null}
      </div>
      {waiting ? <div className="alert warn lp-al">{plural(waiting, "leave request")} for {year} still pending. Approve or reject {waiting === 1 ? "it" : "them"} under Approvals first.</div> : null}
      {noDoj.length ? <div className="lp-al lp-nt">Left out because there is no date of joining: {noDoj.join(", ")}.</div> : null}
      {rows.length ? (
        <div className="scroll-x" style={{ marginTop: 0 }}>
          <table className="grid ta-table">
            <thead><tr><th>Employee</th><th>Leave type</th><th>Closing balance</th><th>Carry forward</th><th>Encash</th><th>Lapse</th><th>Status</th></tr></thead>
            <tbody>{rows.map((r) => {
              const l = r.done ? r.lapsed : lapse(r);
              return <tr key={key(r)}><td>{r.name}<small>{r.code}</small></td><td>{r.type}<small>{yearEndText("annual_fixed", r.rule, r.cap)}</small></td><td className={r.closing < 0 ? "neg" : ""}>{n2(r.closing)}</td><td>{field(r, "carried")}</td><td>{field(r, "encashed")}</td><td className={l < 0 ? "neg" : ""}>{l < 0 ? "Too many days" : n2(l)}</td><td><span className={`pill ${r.done ? "Approved" : ended ? "Pending" : "Cancelled"}`}>{r.done ? "Processed" : ended ? "Pending" : "Preview"}</span></td></tr>;
            })}</tbody>
          </table>
        </div>
      ) : <div className="empty">Nobody on this plan has a balance to process for {year}.</div>}
      <Modal open={ask} onClose={() => setAsk(false)} title={`Finalize year end ${year}`}>
        <div className="modal-b">This updates {plural(todo.length, "balance")} for {year + 1} and can&apos;t be run again for {year}. Encashed days are recorded here for payroll; no payment is made by the HRMS.</div>
        <div className="drawer-f"><button type="button" className="btn out" onClick={() => setAsk(false)}>Cancel</button><button type="button" className="btn pri" disabled={busy} onClick={() => run(() => finalizeYearEnd({ planId, year, rows: todo.map((r) => ({ employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, carried: Number(val(r).carried), encashed: Number(val(r).encashed) })) }), () => setAsk(false))}>{busy ? "Processing…" : "Finalize"}</button></div>
      </Modal>
    </>
  );
}
