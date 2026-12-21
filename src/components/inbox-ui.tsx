"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { commentOnInbox, markNotificationsRead } from "@/app/actions/inbox";
import { toast } from "@/components/toast";

/** Comment box under the activity log; the requester is told. */
export function CommentBox({ id }: { id: number }) {
  const [note, setNote] = useState("");
  const [busy, start] = useTransition();
  const router = useRouter();
  return (
    <div className="ib-cmt">
      <textarea className="inp" aria-label="Add a comment" placeholder="Add a comment" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="button" className="btn out sm" disabled={busy || note.trim().length < 2} onClick={() => start(async () => {
        const r = await commentOnInbox(id, note);
        toast(r.error ?? r.ok ?? "", r.error ? "err" : "ok");
        if (!r.error) { setNote(""); router.refresh(); }
      })}>Post comment</button>
    </div>
  );
}

export function MarkAllRead({ n }: { n: number }) {
  const [busy, start] = useTransition();
  if (!n) return null;
  return <button type="button" className="btn out sm" disabled={busy} onClick={() => start(async () => { await markNotificationsRead(); toast("All caught up"); })}>Mark all as read</button>;
}
