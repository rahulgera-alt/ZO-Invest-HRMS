"use client";
import { useActionState, useState } from "react";
import { cancelLeave, type LeaveState } from "@/app/actions/leave";
import { toast } from "@/components/toast";
import { Modal } from "./modal";

/** Apps Script confirmCancel(): reason is required, saved with the leave. */
export function CancelLeaveDialog({ leaveId, label, sub, open, onClose }: { leaveId: number; label: string; sub?: string; open: boolean; onClose: () => void }) {
  const [state, action, pending] = useActionState<LeaveState, FormData>(async (prev, fd) => {
    const r = await cancelLeave(prev, fd);
    if (r?.ok) { toast(`${r.ok}. ${r.detail ?? ""}`); onClose(); }
    return r;
  }, undefined);
  return (
    <Modal open={open} onClose={onClose} title="Cancel this leave?">
      <form action={action}>
        <input type="hidden" name="id" value={leaveId} />
        <div className="modal-b">
          <p style={{ margin: "0 0 6px" }}>{label}</p>
          <p className="muted" style={{ margin: "0 0 14px", fontSize: 12.5 }}>{sub ?? "The days go back to the balance."} Please let your manager know over email.</p>
          <label htmlFor={`cx-${leaveId}`} style={{ display: "block", fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>Reason for cancelling <span style={{ color: "var(--bad)" }}>*</span></label>
          <textarea className="inp" id={`cx-${leaveId}`} name="note" required minLength={3} maxLength={500} placeholder="e.g. Plans changed, will be working from office" autoFocus />
          <div className={`err ${state?.error ? "show" : ""}`} style={{ marginTop: 10 }} role="alert">{state?.error}</div>
        </div>
        <div className="drawer-f">
          <button type="button" className="btn out" onClick={onClose}>Keep it</button>
          <button className="btn pri" style={{ background: "var(--bad)" }} disabled={pending}>{pending ? <span className="spinner" /> : "Cancel leave"}</button>
        </div>
      </form>
    </Modal>
  );
}

export function CancelLeaveButton({ leaveId, label, sub, className = "btn-cx", text = "Cancel" }: { leaveId: number; label: string; sub?: string; className?: string; text?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{text}</button>
      <CancelLeaveDialog leaveId={leaveId} label={label} sub={sub} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
