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
  { href: "/time/tracking", label: "Attendance Tracking", kids: [
    { href: "/time/tracking", label: "Time Tracking Policy" }, { href: "/time/tracking/allocation", label: "Time Tracking Policy Allocation" },
  ] },
  { href: "/time/leave", label: "Leave", kids: [
    { href: "/time/leave", label: "Leave Plans" }, { href: "/time/leave/types", label: "Leave Types" },
    { href: "/time/leave/balances", label: "Leave Balances" }, { href: "/time/leave/adjustments", label: "Initial Adjustments" },
  ] },
  { href: "/time/reports", label: "Reports" },
];
const TIME_TABS = [
  { href: "/time/dashboard", label: "Dashboard" }, { href: "/time/approvals", label: "Approvals" }, { href: "/time/shifts", label: "Shifts & Holidays" },
  { href: "/time/tracking", label: "Attendance Tracking" }, { href: "/time/leave", label: "Leave" }, { href: "/time/reports", label: "Reports" },
];

const HIRE_TABS = [
  { href: "/hire", label: "Home" }, { href: "/hire/jobs", label: "Jobs" }, { href: "/hire/candidates", label: "Candidates" }, { href: "/hire/interviews", label: "Interviews" },
  { href: "/hire/requisitions", label: "Requisitions" }, { href: "/hire/preboarding", label: "Preboarding" }, { href: "/hire/reports", label: "Reports" },
  { href: "/hire/career", label: "Career site" }, { href: "/hire/refer", label: "Internal jobs" }, { href: "/hire/settings", label: "Settings" },
];
/** Admin Org flyout with Keka's nested submenus. */
const ORG_ADMIN_MENU: Sub[] = [
  { href: "/org/dashboard", label: "Dashboard", kids: [{ href: "/org/dashboard", label: "Overview" }, { href: "/org/dashboard/reports", label: "Reports" }] },
  { href: "/org", label: "Employees", kids: [{ href: "/org", label: "Employee directory" }, { href: "/org/add-employee", label: "Add employee" }] },
  { href: "/org/tree", label: "Org chart" },
  { href: "/hire", label: "Hiring", kids: [
    { href: "/hire", label: "Hire home" }, { href: "/hire/jobs", label: "Jobs" }, { href: "/hire/candidates", label: "Candidates" },
    { href: "/hire/requisitions", label: "Requisitions" }, { href: "/hire/interviews", label: "Interviews" }, { href: "/hire/reports", label: "Hiring reports" },
  ] },
  { href: "/org/onboarding", label: "Onboarding", kids: [
    { href: "/org/onboarding", label: "Preboarding" }, { href: "/org/onboarding/joiners", label: "New Joiners" }, { href: "/org/onboarding/offers", label: "Past Offers" },
    { href: "/org/onboarding/tasks", label: "Onboarding Tasks" }, { href: "/org/onboarding/templates", label: "Task Templates" },
    { href: "/org/onboarding/bgv", label: "Background Verification" }, { href: "/org/onboarding/archived", label: "Archived" }, { href: "/org/onboarding/settings", label: "Settings" },
  ] },
  { href: "/org/exits", label: "Exits", kids: [
    { href: "/org/exits", label: "Summary" }, { href: "/org/exits/process", label: "Exit Process" }, { href: "/org/exits/reverted", label: "Reverted Exits" },
    { href: "/org/exits/tasks", label: "Task Tracking" }, { href: "/org/exits/templates", label: "Task Templates" }, { href: "/org/exits/survey", label: "Exit Survey" }, { href: "/org/exits/settings", label: "Exit Settings" },
  ] },
  { href: "/org/documents", label: "Documents" },
];
const HIRE_MENU: Sub[] = [
  { href: "/hire", label: "Home" }, { href: "/hire/jobs", label: "Jobs" }, { href: "/hire/candidates", label: "Candidates", kids: [
    { href: "/hire/candidates?tab=my", label: "My candidates" }, { href: "/hire/candidates?tab=all", label: "All candidates" }, { href: "/hire/candidates?tab=pool", label: "Talent Pool" },
    { href: "/hire/candidates?tab=archived", label: "Archived" }, { href: "/hire/candidates?tab=duplicates", label: "Duplicates" },
  ] },
  { href: "/hire/interviews", label: "Interviews" }, { href: "/hire/requisitions", label: "Requisitions" }, { href: "/hire/preboarding", label: "Preboarding" },
  { href: "/hire/reports", label: "Reports" }, { href: "/hire/career", label: "Career site" }, { href: "/hire/refer", label: "Internal jobs" }, { href: "/hire/settings", label: "Settings" },
];
const ORG_TABS = [
  { href: "/org/dashboard", label: "Dashboard" }, { href: "/org", label: "Employees" }, { href: "/org/tree", label: "Org chart" },
  { href: "/org/onboarding", label: "Onboarding" }, { href: "/org/exits", label: "Exits" }, { href: "/org/documents", label: "Documents" },
];

/** Dark sidebar: icon above label, purple bar on the active item, red badge on Inbox. */
export function SideNav({ inboxCount, isManager, isAdmin, myId }: { inboxCount: number; isManager: boolean; isAdmin: boolean; myId: number }) {
  const path = usePathname();
  const items: Item[] = [
    { href: "/", label: "Home", icon: <I.home />, match: (p) => p === "/" },
    { href: "/me/attendance", label: "Me", icon: <I.me />, match: (p) => p.startsWith("/me") || p === `/people/${myId}`, menu: [
      { href: "/me/attendance", label: "Attendance" }, { href: "/me/leave", label: "Leave" }, { href: `/people/${myId}`, label: "Profile" },
    ] },
    { href: "/inbox", label: "Inbox", icon: <I.inbox />, match: (p) => p.startsWith("/inbox"), badge: inboxCount, menu: [
      { href: "/inbox", label: `Take Action${inboxCount ? ` (${inboxCount})` : ""}` }, { href: "/inbox?tab=notifications", label: "Notifications" }, { href: "/inbox?tab=archive", label: "Archive" },
    ] },
    ...(isManager ? [{ href: "/team", label: "My Team", icon: <I.team />, match: (p: string) => p === "/team", menu: [{ href: "/team", label: "People" }] }] : []),
    { href: "/org", label: "Org", icon: <I.org />, match: (p) => p.startsWith("/org") || (p.startsWith("/people/") && p !== `/people/${myId}`), hideSm: true, menu: isAdmin ? ORG_ADMIN_MENU : [
      { href: "/org", label: "Employee directory" }, { href: "/org/tree", label: "Org chart" }, { href: "/org/documents", label: "Documents" },
    ] },
    { href: isAdmin ? "/hire" : "/hire/refer", label: "Hire", icon: <I.hire />, match: (p: string) => p.startsWith("/hire"), hideSm: true, menu: isAdmin ? HIRE_MENU : [
      { href: "/hire/refer", label: "Internal jobs" }, { href: "/hire/interviews", label: "My interviews" }, ...(isManager ? [{ href: "/hire/requisitions", label: "Requisitions" }] : []),
    ] },
    ...(isAdmin ? [{ href: "/time/dashboard", label: "Time Attend", icon: <I.alarm />, match: (p: string) => p.startsWith("/time") || p === "/admin/time" || p.startsWith("/team/"), hideSm: true, menu: TIME_MENU }] : []),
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
export function TopTabs({ isAdmin, isManager }: { isManager?: boolean; isAdmin: boolean }) {
  const path = usePathname();
  const sp = useSearchParams();
  const emp = sp.get("emp");
  const q = emp ? `?emp=${emp}` : "";
  let tabs: { href: string; label: string }[] = [];
  if (path === "/") tabs = [{ href: "/", label: "Dashboard" }];
  else if (path.startsWith("/me")) tabs = [
    { href: `/me/attendance${q}`, label: "Attendance" }, { href: `/me/leave${q}`, label: "Leave" },
    ...(path === "/me/onboarding" ? [{ href: "/me/onboarding", label: "Onboarding" }] : []),
  ];
  else if (path.startsWith("/inbox")) tabs = [{ href: "/inbox", label: "Inbox" }];
  else if (path === "/team") tabs = [{ href: "/team", label: "People" }];
  else if (path.startsWith("/team/")) tabs = [{ href: path, label: "Attendance" }];
  else if (path.startsWith("/org")) tabs = isAdmin ? ORG_TABS : [{ href: "/org", label: "Directory" }, { href: "/org/tree", label: "Org chart" }, { href: "/org/documents", label: "Documents" }];
  else if (path.startsWith("/people/")) tabs = [{ href: path, label: "Profile" }];
  // No Admin menu: people admin is reached from the Org directory, Home setup from the Quick Access gear.
  if (path === "/admin") tabs = [{ href: "/org", label: "Directory" }, { href: "/admin", label: "People admin" }];
  if (path === "/admin/content") tabs = [{ href: "/", label: "Dashboard" }, { href: "/admin/content", label: "Home & documents" }];
  if (path === "/admin/time") tabs = TIME_TABS;
  if (path.startsWith("/team/") && isAdmin) tabs = TIME_TABS;
  if (path.startsWith("/time")) tabs = TIME_TABS;
  if (path.startsWith("/forms/")) tabs = [{ href: "/forms/feedback", label: "Feedback Box" }, { href: "/forms/finance", label: "Finance Helpdesk" }];
  if (path === "/admin/forms") tabs = [{ href: "/admin/forms", label: "Form responses" }];
  if (path === "/org/add-employee") tabs = [{ href: "/org", label: "Directory" }, { href: path, label: "Add employee" }];
  if (path.startsWith("/hire")) tabs = isAdmin ? HIRE_TABS : [
    { href: "/hire/refer", label: "Internal jobs" }, { href: "/hire/interviews", label: "My interviews" },
    ...(isManager ? [{ href: "/hire/requisitions", label: "Requisitions" }] : []),
  ];
  return (
    <div className="tabs" id="topTabs">
      {tabs.map((t) => <Link key={t.href} href={t.href} className={t.href.split("?")[0] === path || (t.href.startsWith("/time/") && path.startsWith(`${t.href}/`)) || (t.href === "/time/approvals" && path === "/time/leave-requests") || ((t.href === "/org/exits" || t.href === "/org/onboarding" || t.href === "/org/dashboard" || t.href.startsWith("/hire/")) && path.startsWith(`${t.href}/`)) || (t.href === "/hire/candidates" && path.startsWith("/hire/candidates")) ? "on" : ""}>{t.label}</Link>)}
    </div>
  );
}

/** Underlined tabs inside a page. */
export function SubTabs({ tabs, active }: { tabs: { href: string; label: string }[]; active?: string }) {
  const path = usePathname();
  const cur = active ?? path;
  return <div className="ta-sub">{tabs.map((x) => <Link key={x.href} href={x.href} className={x.href === cur ? "on" : ""}>{x.label}</Link>)}</div>;
}

/** Remember the "View as" person for 12 hours (cleared by "My dashboard" or Exit preview). */
export function setViewAs(id: number | null) {
  document.cookie = id ? `hrms_viewas=${id}; path=/; max-age=43200; samesite=lax` : "hrms_viewas=; path=/; max-age=0; samesite=lax";
}

/** Exit preview: forget the "View as" person and show your own page again. */
export function ExitPreview({ className = "btn-w" }: { className?: string }) {
  const router = useRouter();
  const path = usePathname();
  return <button type="button" className={className} onClick={() => { setViewAs(null); router.push(path); router.refresh(); }}>Exit preview</button>;
}

/** "View as" pill: managers and HR open a report's Me pages (Apps Script #viewAs). */
export function ViewAs({ choices, myId, current }: { choices: { id: number; name: string }[]; myId: number; current: number | null }) {
  const path = usePathname();
  const sp = useSearchParams();
  const router = useRouter();
  const emp = Number(sp.get("emp")) || current || myId;
  // While previewing, keep the pill everywhere so you can always switch back.
  if (choices.length < 2 || !(path === "/" || path.startsWith("/me") || emp !== myId)) return null;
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
export function MeMenu({ name, role, id, preview, signOut }: { name: string; role: string; id: number; preview?: { id: number; name: string } | null; signOut: () => Promise<void> }) {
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
        {preview ? <Link href={`/people/${preview.id}`} onClick={() => setOpen(false)}>{preview.name}&apos;s profile (previewing)</Link> : null}
        <Link href={`/people/${id}`} onClick={() => setOpen(false)}>My profile</Link>
        <form action={signOut}><button>Sign out</button></form>
      </div>
    </div>
  );
}
