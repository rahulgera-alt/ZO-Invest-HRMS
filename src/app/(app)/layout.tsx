import { Suspense } from "react";
import Link from "next/link";
import { accessOf, requireViewer } from "@/lib/auth/current";
import { pendingCount } from "@/lib/inbox";
import { viewChoices, viewAsCookie } from "@/lib/target";
import { SideNav, TopTabs, ViewAs, ThemeButton, MeMenu } from "@/components/nav";
import { TopSearch } from "@/components/top-search";
import { NotifBell } from "@/components/notif-bell";
import { notificationsFor } from "@/lib/notifications";
import { previewViewer } from "@/lib/target";
import { Toaster } from "@/components/toast";
import { ROLES } from "@/components/ui";
import { signOut } from "@/app/actions/auth";

/** Same shell as the Apps Script HRMS: dark 84px sidebar, 58px top bar with uppercase tabs, View as, avatar. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const v = await requireViewer();
  const pv = await previewViewer(v);
  const [inbox, choices, remembered, notices] = await Promise.all([pendingCount(pv ?? v), viewChoices(v), viewAsCookie(), notificationsFor(pv ?? v)]);
  const current = remembered && choices.some((c) => c.id === remembered) ? remembered : null;
  // Previewing someone: the menus show only what they can open (no admin sections, no inbox count).
  const nav = current && current !== v.id ? await accessOf(current) : { isManager: v.isManager, isPeopleAdmin: v.isPeopleAdmin };
  const role = [ROLES[v.role], v.isManager ? "Manager" : ""].filter(Boolean).join(" · ");
  return (
    <div className="app">
      <aside className="side">
        <Link href="/" className="logo" aria-label="Home">ZO</Link>
        <SideNav inboxCount={inbox} isManager={nav.isManager} isAdmin={nav.isPeopleAdmin} myId={v.id} />
        <div className="grow" />
        <ThemeButton />
      </aside>
      <main className="main">
        <header className="top">
          <h1 id="appTitle">ZOInvest HRMS</h1>
          <Suspense fallback={<div className="tabs" />}>
            <TopTabs isManager={nav.isManager} isAdmin={nav.isPeopleAdmin} />
          </Suspense>
          <div className="sp" />
          <TopSearch isAdmin={nav.isPeopleAdmin} isManager={nav.isManager} />
          {v.via === "dev" ? <span className="pill warn hide-sm" data-tip="Signed in without a password on a local dev server">Dev sign-in</span> : null}
          <Suspense fallback={null}>
            <ViewAs choices={choices} myId={v.id} current={current} />
          </Suspense>
          <NotifBell items={notices} />
          <MeMenu name={v.name} role={role} id={v.id} signOut={signOut} />
        </header>
        <div className="page">{children}</div>
      </main>
      <Toaster />
    </div>
  );
}
