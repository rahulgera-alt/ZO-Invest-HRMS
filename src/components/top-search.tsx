"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { initials } from "@/lib/initials";

type Person = { id: number; name: string; code: string; title: string | null; dept: string | null; email: string | null; loc: string | null; phone: string | null };
type Action = { label: string; href: string; keys: string };
type Hit = { kind: "person"; p: Person } | { kind: "action"; a: Action };

/** Keka-style "Search employees or actions (Ex: Apply Leave)" with Alt+K. */
export function TopSearch({ isAdmin, isManager }: { isAdmin: boolean; isManager: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState<Person[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [sel, setSel] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const ACTIONS: Action[] = [
    { label: "Apply Leave", href: "/me/leave?apply=go", keys: "apply request leave time off" },
    { label: "My Attendance", href: "/me/attendance", keys: "attendance clock in punch regularize regularise wfh" },
    { label: "My Leave & Balances", href: "/me/leave", keys: "leave balance history" },
    { label: "Inbox / Approvals", href: "/inbox", keys: "inbox approvals tasks approve" },
    { label: "Feedback Box", href: "/forms/feedback", keys: "feedback box suggestion concern grievance anonymous founders" },
    { label: "Finance Helpdesk", href: "/forms/finance", keys: "finance query salary payroll reimbursement tax helpdesk" },
    { label: "Employee Directory", href: "/org", keys: "directory employees people" },
    { label: "Org Chart", href: "/org/tree", keys: "org chart tree hierarchy" },
    { label: "Documents & Policies", href: "/org/documents", keys: "documents policies policy handbook" },
    ...(isManager ? [{ label: "My Team", href: "/team", keys: "team reports calendar" }] : []),
    ...(isAdmin ? [
      { label: "Time Attend Dashboard", href: "/time/dashboard", keys: "dashboard attendance summary analytics time" },
      { label: "Leave Requests", href: "/time/leave-requests", keys: "leave approvals pending requests" },
      { label: "Leave Plans", href: "/time/leave", keys: "leave plans quota year end processing carry forward encash" },
      { label: "Leave Types", href: "/time/leave/types", keys: "leave types add sick maternity" },
      { label: "Leave Balances (all employees)", href: "/time/leave/balances", keys: "leave balances adjust adjustment" },
      { label: "Initial Leave Adjustments", href: "/time/leave/adjustments", keys: "opening balance import leave initial adjustments" },
      { label: "Time Tracking Policy", href: "/time/tracking", keys: "attendance tracking policy clock in wfh rules capture" },
      { label: "Time Tracking Policy Allocation", href: "/time/tracking/allocation", keys: "attendance tracking policy allocation assign employees" },
      { label: "Attendance Month View", href: "/team/attendance", keys: "attendance month grid everyone muster" },
      { label: "Reports", href: "/time/reports", keys: "reports download export csv" },
      { label: "Shifts & Holidays", href: "/time/shifts", keys: "shift holidays settings leave types" },
      { label: "Form responses (feedback & finance)", href: "/admin/forms", keys: "form responses feedback finance queries" },
      { label: "Add Employee", href: "/admin/people/new", keys: "add new employee hire onboard" },
    ] : []),
  ];
  const term = q.trim().toLowerCase();
  const actions = term ? ACTIONS.filter((a) => `${a.label} ${a.keys}`.toLowerCase().includes(term)).slice(0, 5) : ACTIONS.slice(0, 4);
  const words = term.split(/\s+/).filter(Boolean);
  const people = term ? all.filter((p) => { const hay = [p.name, p.code, p.title, p.dept, p.email].filter(Boolean).join(" ").toLowerCase(); return words.every((w) => hay.includes(w)); })
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(words[0])) - Number(!b.name.toLowerCase().startsWith(words[0]))).slice(0, 8) : [];
  const hits: Hit[] = [...(term ? people.map((p) => ({ kind: "person" as const, p })) : []), ...actions.map((a) => ({ kind: "action" as const, a }))];

  // Load the directory once (on first focus), then filter on the device: instant, no per-keystroke round trip.
  const load = () => {
    if (state !== "idle" && state !== "error") return;
    setState("loading");
    fetch("/api/search", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d) => { setAll(d.people ?? []); setState("ready"); })
      .catch(() => setState("error"));
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); setOpen(true); } };
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", key);
    document.addEventListener("mousedown", out);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("mousedown", out); };
  }, []);

  const go = (h: Hit) => {
    setOpen(false); setQ(""); input.current?.blur();
    router.push(h.kind === "person" ? `/people/${h.p.id}` : h.a.href.replace("apply=go", `apply=${Date.now()}`));
  };
  const isMac = useSyncExternalStore(() => () => {}, () => /Mac/.test(navigator.platform), () => false);

  return (
    <div className="ts" ref={box}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input ref={input} value={q} placeholder="Search employees or actions (Ex: Apply Leave)" aria-label="Search employees or actions"
        role="combobox" aria-expanded={open} aria-controls="ts-list"
        onFocus={() => { setOpen(true); load(); }}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setSel(0); load(); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(hits.length - 1, s + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
          else if (e.key === "Enter" && hits[sel]) { e.preventDefault(); go(hits[sel]); }
          else if (e.key === "Escape") { setOpen(false); input.current?.blur(); }
        }} />
      <kbd>{isMac ? "⌥" : "Alt"} + K</kbd>
      {open ? (
        <div className="ts-pop" id="ts-list" role="listbox">
          {term && people.length ? <div className="ts-h">Employees</div> : null}
          {hits.map((h, i) => h.kind === "person" ? (
            <button key={`p${h.p.id}`} type="button" role="option" aria-selected={i === sel} className={i === sel ? "on" : ""} onMouseEnter={() => setSel(i)} onClick={() => go(h)}>
              <span className="avatar ts-av">{initials(h.p.name)}</span>
              <span className="ts-t">
                <span className="ts-n"><b>{h.p.name}</b>{h.p.title ? <em>{h.p.title}</em> : null}<i>#{h.p.code}</i></span>
                <span className="ts-m">
                  {h.p.dept ? <span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.4 3-5.4 6-5.4s5.4 2 6 5.4" /><path d="M16 4.5a3 3 0 0 1 0 6M18 14.8c1.8.7 2.8 2.5 3 5.2" /></svg>{h.p.dept}</span> : null}
                  {h.p.email ? <span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>{h.p.email}</span> : null}
                  {h.p.phone ? <span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg>{h.p.phone}</span> : null}
                  {h.p.loc ? <span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>{h.p.loc}</span> : null}
                </span>
              </span>
            </button>
          ) : null)}
          {actions.length ? <div className="ts-h">{term ? "Actions" : "Quick actions"}</div> : null}
          {hits.map((h, i) => h.kind === "action" ? (
            <button key={`a${h.a.href}`} type="button" role="option" aria-selected={i === sel} className={i === sel ? "on" : ""} onMouseEnter={() => setSel(i)} onClick={() => go(h)}>
              <span className="ts-ic">↗</span><span className="ts-t"><b>{h.a.label}</b></span>
            </button>
          ) : null)}
          {term && state === "loading" && !people.length ? <div className="ts-empty">Loading colleagues…</div> : null}
          {term && state === "error" && !people.length ? <div className="ts-empty">Couldn&apos;t load colleagues. <button type="button" className="ts-retry" onClick={load}>Try again</button></div> : null}
          {term && state === "ready" && !hits.length ? <div className="ts-empty">No employees or actions match “{q}”. <Link href={`/org?q=${encodeURIComponent(q)}`} onClick={() => setOpen(false)}>Search the directory</Link></div> : null}
        </div>
      ) : null}
    </div>
  );
}
