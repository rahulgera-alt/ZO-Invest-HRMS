"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Tab = { href: string; label: string; match: (p: string) => boolean; subs?: { href: string; label: string }[] };

/** Hire's own menu (Keka): Home, Jobs, Candidates… with + New, then the section's sub-tabs. The purple top bar and candidate search come from the app header (hire-search.tsx + .main:has(.hire) CSS). */
export function HireBar({ isAdmin, isManager, onTeam }: { isAdmin: boolean; isManager: boolean; onTeam?: boolean }) {
  const path = usePathname();
  const tab = useSearchParams().get("tab");
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  const candidates: Tab = { href: "/hire/candidates", label: "Candidates", match: (p) => p.startsWith("/hire/candidates"),
    subs: [["my", "My Candidates"], ["all", "All Candidates"], ["pool", "Talent Pool"], ["archived", "Archived"], ["duplicates", "Duplicates"]].map(([k, label]) => ({ href: `/hire/candidates?tab=${k}`, label })) };
  const tabs: Tab[] = isAdmin ? [
    { href: "/hire", label: "Home", match: (p) => p === "/hire" || p === "/hire/insights" || p === "/hire/interviews",
      subs: [{ href: "/hire", label: "Dashboard" }, { href: "/hire/insights", label: "Insights" }, { href: "/hire/interviews", label: "Interviews" }] },
    { href: "/hire/jobs", label: "Jobs", match: (p) => p.startsWith("/hire/jobs") || p.startsWith("/hire/requisitions") },
    candidates,
    { href: "/hire/preboarding", label: "Preboarding", match: (p) => p.startsWith("/hire/preboarding") },
    { href: "/hire/reports", label: "Reports", match: (p) => p.startsWith("/hire/reports") },
    { href: "/hire/career", label: "Career site", match: (p) => p.startsWith("/hire/career") },
    { href: "/hire/settings", label: "Settings", match: (p) => p.startsWith("/hire/settings") || p.startsWith("/hire/refer") },
  ] : [
    { href: "/hire/refer", label: "Internal jobs", match: (p) => p.startsWith("/hire/refer") },
    ...(onTeam ? [{ href: "/hire/jobs", label: "Jobs", match: (p: string) => p.startsWith("/hire/jobs") }, candidates] : []),
    { href: "/hire/interviews", label: "My interviews", match: (p) => p.startsWith("/hire/interviews") || (!onTeam && p.startsWith("/hire/candidates")) },
    ...(isManager ? [{ href: "/hire/requisitions", label: "Requisitions", match: (p: string) => p.startsWith("/hire/requisitions") }] : []),
  ];
  const cur = tabs.find((t) => t.match(path));
  // Detail pages (a job, a candidate, a requisition) keep the menu but drop the sub-tabs.
  const detail = /^\/hire\/(jobs|candidates|requisitions)\/[^/]+/.test(path);

  return (
    <div className="hb">
      <nav className="hb-nav" aria-label="Hire">
        <div className="hb-links">{tabs.map((t) => <Link key={t.href} href={t.href} className={t === cur ? "on" : ""} aria-current={t === cur ? "page" : undefined}>{t.label}</Link>)}</div>
        {isAdmin || isManager ? (
          <div className="hb-new" ref={menu}>
            <button type="button" className="btn pri" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>+ New</button>
            {open ? (
              <div className="hb-menu" role="menu">
                {isAdmin ? <Link role="menuitem" href="/hire/jobs/new" onClick={() => setOpen(false)}><b>Job</b><span>Open a new position</span></Link> : null}
                {isAdmin ? <Link role="menuitem" href="/hire/candidates/new" onClick={() => setOpen(false)}><b>Candidate</b><span>Add someone to a job</span></Link> : null}
                <Link role="menuitem" href="/hire/requisitions?new=1" onClick={() => setOpen(false)}><b>Requisition</b><span>Ask for approved headcount</span></Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </nav>
      {cur?.subs && !detail ? (
        <div className="hb-sub">{cur.subs.map((s) => <Link key={s.href} href={s.href} className={s.href === (path === "/hire/candidates" ? `${path}?tab=${tab ?? "my"}` : path) ? "on" : ""}>{s.label}</Link>)}</div>
      ) : null}
    </div>
  );
}
