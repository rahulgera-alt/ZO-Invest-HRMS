"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { cancelAttendanceRequest } from "@/app/actions/attendance";
import { I } from "@/components/icons";
import { toast } from "@/components/toast";
import { CancelLeaveDialog } from "./cancel-leave";

/** ⋮ on a pending leave request row → "Cancel request" (Apps Script reqRow menu). */
export function ReqMenu({ leaveId, label }: { leaveId: number; label: string }) {
  const [open, setOpen] = useState(false);
  const [dlg, setDlg] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <div style={{ position: "relative" }} ref={ref}>
      <button type="button" className="dots" aria-label="Actions" aria-expanded={open} onClick={() => setOpen((o) => !o)}><I.dots /></button>
      <div className={`menu ${open ? "show" : ""}`}><button type="button" className="danger" onClick={() => { setOpen(false); setDlg(true); }}>Cancel request</button></div>
      <CancelLeaveDialog open={dlg} onClose={() => setDlg(false)} leaveId={leaveId} label={label} sub="The request will be withdrawn." />
    </div>
  );
}

export function WithdrawButton({ id }: { id: number }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn-cx" disabled={pending} onClick={() => start(async () => {
      const fd = new FormData(); fd.set("id", String(id));
      const r = await cancelAttendanceRequest(fd);
      toast(r.error ?? r.ok ?? "Request withdrawn", r.error ? "err" : "ok");
    })}>{pending ? "…" : "Withdraw"}</button>
  );
}
