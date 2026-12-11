"use client";
import { useState, useTransition } from "react";
import { decideLeave } from "@/app/actions/leave";
import { decideAttendanceRequest } from "@/app/actions/attendance";
import { closeInboxItem } from "@/app/actions/inbox";
import { toast } from "@/components/toast";
import { Modal } from "./modal";

/** Reject / Approve on an approval row; each opens the Apps Script decide() modal with a comment. */
export function DecideButtons({ kind, id, who, summary, what, compact }: { kind: "leave" | "att"; id: number; who: string; summary: string; what: string; compact?: boolean }) {
  const [dec, setDec] = useState<"approve" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  const close = () => { setDec(null); setNote(""); setErr(""); };
  const send = () => start(async () => {
    if (dec === "reject" && note.trim().length < 3) { setErr("Add a reason for rejecting."); return; }
    const fd = new FormData();
    fd.set("id", String(id)); fd.set("decision", dec!); fd.set("note", note);
    try {
      const r = await ({ leave: decideLeave, att: decideAttendanceRequest })[kind](fd);
      if (r?.error) { setErr(r.error); return; }
      toast(dec === "approve" ? `Approved ${who.split(" ")[0]}'s ${what}` : `Rejected ${who.split(" ")[0]}'s ${what}`);
      close();
    } catch { setErr("Couldn't save. Try again."); }
  });
  return (
    <>
      {compact ? (
        <div className="acts-ic">
          <button type="button" className="ic-ok" aria-label={`Approve ${who}'s ${what}`} data-tip="Approve" onClick={() => setDec("approve")}>✓</button>
          <button type="button" className="ic-bad" aria-label={`Reject ${who}'s ${what}`} data-tip="Reject" onClick={() => setDec("reject")}>✕</button>
        </div>
      ) : (
        <div className="acts">
          <button type="button" className="btn bad" onClick={() => setDec("reject")}>Reject</button>
          <button type="button" className="btn ok" onClick={() => setDec("approve")}>Approve</button>
        </div>
      )}
      <Modal open={!!dec} onClose={close} title={`${dec === "approve" ? "Approve" : "Reject"} ${what}`}>
        <div className="modal-b">
          <p style={{ margin: "0 0 12px" }}><b>{who}</b> · {summary}</p>
          <label htmlFor="decC" style={{ fontSize: 13 }}>Comment <span className="muted">{dec === "approve" ? `(optional, shared with ${who.split(" ")[0]})` : "(required)"}</span></label>
          <textarea className="inp" id="decC" style={{ marginTop: 8 }} value={note} onChange={(e) => setNote(e.target.value)} autoFocus
            placeholder={dec === "approve" ? ({ leave: "Enjoy your time off!", att: "Optional note" })[kind] : "Reason for rejection"} />
          {dec === "approve" && kind === "leave" ? <p className="muted" style={{ fontSize: 12, margin: "10px 0 0" }}>On approval the dates are marked as Leave in attendance and the balance updates automatically.</p> : null}
          {dec === "approve" && kind === "att" ? <p className="muted" style={{ fontSize: 12, margin: "10px 0 0" }}>On approval the attendance day is updated straight away.</p> : null}
          <div className={`err ${err ? "show" : ""}`} style={{ marginTop: 10 }} role="alert">{err}</div>
        </div>
        <div className="drawer-f">
          <button type="button" className="btn out" onClick={close}>Back</button>
          <button type="button" className={`btn ${dec === "approve" ? "ok" : "pri"}`} style={dec === "reject" ? { background: "var(--bad)" } : undefined} disabled={pending} onClick={send}>
            {pending ? <span className="spinner" /> : dec === "approve" ? "Approve" : "Reject"}
          </button>
        </div>
      </Modal>
    </>
  );
}

/** Generic task: dismiss without acting. */
export function DismissButton({ id }: { id: number }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn out" disabled={pending} onClick={() => start(async () => {
      const fd = new FormData(); fd.set("id", String(id)); fd.set("status", "dismissed");
      try { await closeInboxItem(fd); toast("Task dismissed"); } catch (e) { toast((e as Error).message, "err"); }
    })}>Dismiss</button>
  );
}
