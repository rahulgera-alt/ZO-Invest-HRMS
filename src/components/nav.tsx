"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { I } from "@/components/icons";
import { initials } from "@/lib/initials";

type Sub = { href: string; label: string; kids?: { href: string; label: string }[] };
type Item = { href: string; label: string; icon: React.ReactNode; match: (p: string) => boolean; badge?: number; hideSm?: boolean; menu?: Sub[] };

/** Admin-only Time Attend section (Keka "Time Attend"). */
const TIME_MENU: Sub[] = [
  { href: "/time/dashboard", label: "Dashboard", kids: [
    { href: "/time/dashboard?tab=attendance", label: "Attendance Summary" }, { href: "/time/dashboard?tab=attendance-analytics", label: "Attendance Analytics" },
    { href: "/time/dashboard?tab=leave", label: "Leave Summary" }, { href: "/time/dashboard?tab=leave-analytics", label: "Leave Analytics" },
  ] },
  { href: "/time/approvals", label: "Approvals" },
  { href: "/time/shifts", label: "Shifts & Holidays" },
  { href: "/time/tracking", label: "Attendance Tracking" },
  { href: "/time/overtime", label: "Overtime" },
  { href: "/time/leave", label: "Leave" },
  { href: "/time/reports", label: "Reports" },
  { href: "/time/settings", label: "Settings" },
];
const TIME_TABS = [
  { href: "/time/dashboard", label: "Dashboard" }, { href: "/time/approvals", label: "Approvals" }, { href: "/time/shifts", label: "Shifts & Holidays" },
  { href: "/time/tracking", label: "Attendance Tracking" }, { href: "/time/overtime", label: "Overtime" }, { href: "/time/leave", label: "Leave" },
  { href: "/time/reports", label: "Reports" }, { href: "/time/settings", label: "Settings" },
];

/** Dark sidebar: icon above label, purple bar on the active item, red badge on Inbox. */
export function SideNav({ inboxCount, isManager, isAdmin, myId }: { inboxCount: number; isManager: boolean; isAdmin: boolean; myId: number }) {
  const path = usePathname();
  const items: Item[] = [
    { href: "/", label: "Home", icon: <I.home />, match: (p) => p === "/" },
    { href: "/me/attendance", label: "Me", icon: <I.me />, match: (p) => p.startsWith("/me") || p === `/people/${myId}`, menu: [
      { href: "/me/attendance", label: "Attendance" }, { href: "/me/leave", label: "Leave" },
    ] },
    { href: "/inbox", label: "Inbox", icon: <I.inbox />, match: (p) => p.startsWith("/inbox"), badge: inboxCount, menu: [{ href: "/inbox", label: `Approvals${inboxCount ? ` (${inboxCount})` : ""}` }] },
    ...(isManager ? [{ href: "/team", label: "My Team", icon: <I.team />, match: (p: string) => p === "/team" || (p.startsWith("/team/") && !isAdmin), menu: [{ href: "/team", label: "People" }, { href: "/team/attendance", label: "Attendance" }] }] : []),
    { href: "/org", label: "Org", icon: <I.org />, match: (p) => p.startsWith("/org") || (p.startsWith("/people/") && p !== `/people/${myId}`), hideSm: true, menu: [
      { href: "/org", label: "Employee directory" }, { href: "/org/tree", label: "Org chart" }, { href: "/org/documents", label: "Documents" },
    ] },
    ...(isAdmin ? [{ href: "/time/dashboard", label: "Time Attend", icon: <I.alarm />, match: (p: string) => p.startsWith("/time"), hideSm: true, menu: TIME_MENU }] : []),
    ...(isAdmin ? [{ href: "/admin", label: "Admin", icon: <I.admin />, match: (p: string) => p.startsWith("/admin") || (p.startsWith("/team/") && !isManager), hideSm: true, menu: [
      { href: "/admin", label: "People admin", kids: [{ href: "/admin", label: "All employees" }, { href: "/admin/people/new", label: "Add employee" }] },
      { href: "/admin/time", label: "Time & leave" }, { href: "/team/attendance", label: "Attendance grid" },
      { href: "/admin/content", label: "Home & documents" },
    ] }] : []),
  ];
  // Closing the flyout after a click: drop focus so :focus-within no longer holds it open.
  const done = () => { (document.activeElement as HTMLElement | null)?.blur(); };
  const cur = (h: string) => h.split("?")[0] === path && !h.includes("?");
  return (
    <nav className="nav" aria-label="Main">
      {items.map((it) => (
        <div key={it.href} className={`nv ${it.hideSm ? "hide-sm" : ""}`}>
          <Link href={it.href} className={it.match(path) ? "on" : ""} aria-current={it.match(path) ? "page" : undefined} onClick={done}>
            {it.icon}
            <span>{it.label}</span>
            {it.badge ? <span className="badge">{it.badge > 99 ? "99+" : it.badge}</span> : null}
          </Link>
          {it.menu ? (
            <div className="fly" role="menu" aria-label={it.label}>
              {it.menu.map((m) => m.kids ? (
                <div key={m.label} className="fly-sub">
                  <Link href={m.href} role="menuitem" className={m.kids.some((k) => cur(k.href)) ? "on" : ""} onClick={done}>{m.label}<span className="chev" aria-hidden>›</span></Link>
                  <div className="fly fly2" role="menu" aria-label={m.label}>
                    {m.kids.map((k) => <Link key={k.href} href={k.href} role="menuitem" className={cur(k.href) ? "on" : ""} onClick={done}>{k.label}</Link>)}
                  </div>
                </div>
              ) : <Link key={m.href} href={m.href} role="menuitem" className={cur(m.href) ? "on" : ""} onClick={done}>{m.label}</Link>)}
            </div>
          ) : null}
        </div>
      ))}
    </nav>
  );
}

/** Uppercase tabs in the top bar, per section (Apps Script #topTabs). */
export function TopTabs({ isManager, isAdmin }: { isManager: boolean; isAdmin: boolean }) {
  const path = usePathname();
  const sp = useSearchParams();
  const emp = sp.get("emp");
  const q = emp ? `?emp=${emp}` : "";
  let tabs: { href: string; label: string }[] = [];
  if (path === "/") tabs = [{ href: "/", label: "Dashboard" }];
  else if (path.startsWith("/me")) tabs = [
    { href: `/me/attendance${q}`, label: "Attendance" }, { href: `/me/leave${q}`, label: "Leave" },
  ];
  else if (path.startsWith("/inbox")) tabs = [{ href: "/inbox", label: "Approvals" }];
  else if (path.startsWith("/team")) tabs = [...(isManager ? [{ href: "/team", label: "People" }] : []), { href: "/team/attendance", label: isAdmin ? "Attendance grid" : "Attendance" }];
  else if (path.startsWith("/org")) tabs = [{ href: "/org", label: "Directory" }, { href: "/org/tree", label: "Org chart" }, { href: "/org/documents", label: "Documents" }];
  else if (path.startsWith("/people/")) tabs = [{ href: path, label: "Profile" }];
  const ADMIN = [{ href: "/admin", label: "People admin" }, { href: "/admin/time", label: "Time & leave" }, { href: "/admin/content", label: "Home & documents" }, { href: "/team/attendance", label: "Attendance grid" }];
  if (path.startsWith("/admin")) tabs = ADMIN;
  if (path.startsWith("/team") && isAdmin && !isManager) tabs = ADMIN;
  if (path.startsWith("/time")) tabs = TIME_TABS;
  if (path === "/admin/people/new") tabs = [{ href: "/admin", label: "People admin" }, { href: path, label: "Add employee" }];
  return (
    <div className="tabs" id="topTabs">
      {tabs.map((t) => <Link key={t.href} href={t.href} className={t.href.split("?")[0] === path ? "on" : ""}>{t.label}</Link>)}
    </div>
  );
}

/** Remember the "View as" person for 12 hours (cleared by "My dashboard" or Exit preview). */
export function setViewAs(id: number | null) {
  document.cookie = id ? `hrms_viewas=${id}; path=/; max-age=43200; samesite=lax` : "hrms_viewas=; path=/; max-age=0; samesite=lax";
}

/** Exit preview: forget the "View as" person and show your own page again. */
export function ExitPreview() {
  const router = useRouter();
  const path = usePathname();
  return <button type="button" className="btn-w" onClick={() => { setViewAs(null); router.push(path); router.refresh(); }}>Exit preview</button>;
}

/** "View as" pill: managers and HR open a report's Me pages (Apps Script #viewAs). */
export function ViewAs({ choices, myId, current }: { choices: { id: number; name: string }[]; myId: number; current: number | null }) {
  const path = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  if (choices.length < 2 || !(path === "/" || path.startsWith("/me"))) return null;
  const emp = Number(sp.get("emp")) || current || myId;
  const previewing = emp !== myId;
  return (
    <div className="viewas">
      {previewing ? "Previewing" : "View as"}
      <select aria-label="View as" value={previewing ? emp : ""} onChange={(e) => {
        const id = Number(e.target.value);
        setViewAs(id && id !== myId ? id : null);
        router.push(path); // same page, now for the chosen person
        router.refresh();
      }}>
        <option value="">My dashboard</option>
        {choices.filter((c) => c.id !== myId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </div>
  );
}

const themeSub = (cb: () => void) => { window.addEventListener("hrms-theme", cb); return () => window.removeEventListener("hrms-theme", cb); };
export function ThemeButton() {
  const dark = useSyncExternalStore(themeSub, () => document.body.classList.contains("dark"), () => false);
  return (
    <button type="button" className="iconbtn" id="themeBtn" data-tip="Toggle dark mode" aria-label="Toggle dark mode"
      style={{ background: "transparent", borderColor: "#3a3852", color: "#b9b6cf" }}
      onClick={() => {
        const d = !document.body.classList.contains("dark");
        document.body.classList.toggle("dark", d);
        try { localStorage.setItem("hrms-dark", d ? "1" : ""); } catch { /* private mode */ }
        window.dispatchEvent(new Event("hrms-theme"));
      }}>
      {dark ? <I.sun /> : <I.moon />}
    </button>
  );
}

/** Avatar in the top bar; opens My profile / Sign out. */
export function MeMenu({ name, role, id, signOut }: { name: string; role: string; id: number; signOut: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <div className="me-menu" ref={ref}>
      <button type="button" aria-label="Account" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-tip={open ? undefined : `${name} · ${role}`}>
        <span className="avatar" id="meAvatar">{initials(name)}</span>
      </button>
      <div className={`rmenu ${open ? "show" : ""}`}>
        <div className="lbl"><b>{name}</b>{role}</div>
        <Link href={`/people/${id}`} onClick={() => setOpen(false)}>My profile</Link>
        <form action={signOut}><button>Sign out</button></form>
      </div>
    </div>
  );
}
