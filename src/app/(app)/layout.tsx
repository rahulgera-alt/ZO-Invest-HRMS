import { Suspense } from "react";
import Link from "next/link";
import { requireViewer } from "@/lib/auth/current";
import { pendingCount } from "@/lib/inbox";
import { viewChoices, viewAsCookie } from "@/lib/target";
import { SideNav, TopTabs, ViewAs, ThemeButton, MeMenu } from "@/components/nav";
import { Toaster } from "@/components/toast";
import { ROLES } from "@/components/ui";
import { signOut } from "@/app/actions/auth";

/** Same shell as the Apps Script HRMS: dark 84px sidebar, 58px top bar with uppercase tabs, View as, avatar. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const v = await requireViewer();
  const [inbox, choices, remembered] = await Promise.all([pendingCount(v), viewChoices(v), viewAsCookie()]);
  const current = remembered && choices.some((c) => c.id === remembered) ? remembered : null;
  const role = [ROLES[v.role], v.isManager ? "Manager" : ""].filter(Boolean).join(" · ");
  return (
    <div className="app">
      <aside className="side">
        <Link href="/" className="logo" aria-label="Home">ZO</Link>
        <SideNav inboxCount={inbox} isManager={v.isManager} isAdmin={v.isPeopleAdmin} myId={v.id} />
        <div className="grow" />
        <ThemeButton />
      </aside>
      <main className="main">
        <header className="top">
          <h1 id="appTitle">ZOInvest HRMS</h1>
          <Suspense fallback={<div className="tabs" />}>
            <TopTabs isManager={v.isManager} isAdmin={v.isPeopleAdmin} />
          </Suspense>
          <div className="sp" />
          {v.via === "dev" ? <span className="pill warn hide-sm" data-tip="Signed in without a password on a local dev server">Dev sign-in</span> : null}
          <Suspense fallback={null}>
            <ViewAs choices={choices} myId={v.id} current={current} />
          </Suspense>
          <MeMenu name={v.name} role={role} id={v.id} signOut={signOut} />
        </header>
        <div className="page">{children}</div>
      </main>
      <Toaster />
    </div>
  );
}
