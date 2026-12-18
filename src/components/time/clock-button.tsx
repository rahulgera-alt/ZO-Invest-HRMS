"use client";
import { useState, useTransition } from "react";
import { clockPunch } from "@/app/actions/attendance";
import type { ClockAccess } from "@/lib/policy-config";
import { toast } from "@/components/toast";
import { Modal } from "./modal";

const locate = () => new Promise<{ lat: number; lng: number }>((res, rej) => {
  if (!navigator.geolocation) return rej(new Error("This browser can't share a location."));
  navigator.geolocation.getCurrentPosition(
    (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude }),
    (e) => rej(new Error(e.code === 1 ? "Allow location access in your browser to clock in remotely." : "Couldn't get your location. Try again.")),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  );
});

/** Web or remote clock-in/out, as the person's time tracking policy allows. */
export function ClockButton({ access, next, className, style }: { access: NonNullable<ClockAccess>; next: "IN" | "OUT"; className: string; style?: React.CSSProperties }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const [comment, setComment] = useState("");
  const remote = access.mode === "remote";
  const label = `${remote ? "Remote" : "Web"} Clock-${next === "IN" ? "in" : "out"}`;
  const punch = () => start(async () => {
    let spot: { lat: number; lng: number } | undefined;
    if (remote) {
      try { spot = await locate(); } catch (e) { toast((e as Error).message, "err"); return; }
    }
    try {
      const r = await clockPunch(spot ? { ...spot, comment: comment.trim() || undefined } : undefined);
      toast(r.error ?? r.ok ?? "Saved", r.error ? "err" : "ok");
      if (!r.error) { setAsk(false); setComment(""); }
    } catch { toast("Couldn't save the punch. Try again.", "err"); }
  });
  return (
    <>
      <button type="button" className={className} style={style} disabled={pending} onClick={() => (remote ? setAsk(true) : punch())}>{pending ? "Saving…" : label}</button>
      <Modal open={ask} onClose={() => setAsk(false)} title={label}>
        <div className="modal-b regf">
          <div className="cur">Your current location is saved with this punch.{access.approval ? " Your first remote clock-in of the day goes to your manager for approval." : ""}</div>
          <div><label htmlFor="rc-c">Comment {access.comment ? <span className="req">*</span> : "(optional)"}</label>
            <textarea className="inp" id="rc-c" maxLength={300} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="e.g. At a client meeting" /></div>
        </div>
        <div className="drawer-f">
          <button type="button" className="btn out" onClick={() => setAsk(false)}>Cancel</button>
          <button type="button" className="btn pri" disabled={pending || (access.comment && !comment.trim())} onClick={punch}>{pending ? "Getting location…" : label}</button>
        </div>
      </Modal>
    </>
  );
}
