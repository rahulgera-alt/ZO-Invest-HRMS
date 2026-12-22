"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { TopSearch } from "@/components/top-search";

/** In Hire the top bar searches candidates (Keka: "Search candidates by name, phone number or email"); everywhere else, employees and actions. */
export function HeaderSearch({ isAdmin, isManager }: { isAdmin: boolean; isManager: boolean }) {
  const path = usePathname();
  const sp = useSearchParams();
  if (!(isAdmin && path.startsWith("/hire"))) return <TopSearch isAdmin={isAdmin} isManager={isManager} />;
  const q = path === "/hire/candidates" ? sp.get("q") ?? "" : "";
  return (
    <form action="/hire/candidates" className="hb-search" role="search">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input type="hidden" name="tab" value="all" />
      <input name="q" defaultValue={q} key={q} placeholder="Search candidates by name, phone number or email" aria-label="Search candidates by name, phone number or email" />
      <span className="hb-chip">Candidates</span>
    </form>
  );
}
