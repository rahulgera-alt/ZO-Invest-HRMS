"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type Notice = { id: string; at: string; text: string; sub: string; href: string; kind: "task" | "ok" | "bad" | "info" };

const KEY = "hrms-notif-seen";
const sub = (cb: () => void) => { window.addEventListener("hrms-notif", cb); window.addEventListener("storage", cb); return () => { window.removeEventListener("hrms-notif", cb); window.removeEventListener("storage", cb); }; };
const seenAt = () => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

/** Bell in the top bar. Unread = newer than the last time you opened it (remembered in this browser). */
export function NotifBell({ items }: { items: Notice[] }) {
  const [open, setOpen] = useState(false);
  const [was, setWas] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSyncExternalStore(sub, seenAt, () => "￿");
  const unread = items.filter((n) => n.at > seen).length;
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) setWas(seen);
    if (next && items.length) { try { localStorage.setItem(KEY, items[0].at > seen ? items[0].at : seen); } catch { /* private mode */ } window.dispatchEvent(new Event("hrms-notif")); }
  };
  return (
    <div className="nb" ref={ref}>
      <button type="button" className="nb-btn" aria-label={`Notifications${unread ? ` (${unread} new)` : ""}`} aria-expanded={open} onClick={toggle} data-tip={open ? undefined : "Notifications"}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0" /></svg>
        {unread ? <span className="nb-dot">{unread > 9 ? "9+" : unread}</span> : null}
      </button>
      {open ? (
        <div className="nb-pop" role="dialog" aria-label="Notifications">
          <div className="nb-h"><b>Notifications</b><Link href="/inbox" onClick={() => setOpen(false)}>Open Inbox</Link></div>
          {items.length ? items.slice(0, 15).map((n) => (
            <Link key={n.id} href={n.href} className={`nb-i ${n.at > was ? "new" : ""}`} onClick={() => setOpen(false)}>
              <span className={`nb-k ${n.kind}`}>{n.kind === "task" ? "!" : n.kind === "ok" ? "✓" : n.kind === "bad" ? "✕" : "★"}</span>
              <span className="nb-t"><b>{n.text}</b>{n.sub ? <small>{n.sub}</small> : null}</span>
              <time>{ago(n.at)}</time>
            </Link>
          )) : <div className="nb-empty">You&apos;re all caught up.</div>}
        </div>
      ) : null}
    </div>
  );
}
