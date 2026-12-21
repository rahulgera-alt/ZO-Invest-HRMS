import { redirect } from "next/navigation";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { isPreviewing } from "@/lib/target";
import { SubTabs } from "@/components/nav";

/** Org → Dashboard (Keka): Summary, Employee Reports, Audit Logs. HR only. */
export default async function OrgDashLayout({ children }: { children: React.ReactNode }) {
  const v = await requirePeopleAdmin();
  if (await isPreviewing(v)) redirect("/");
  return (
    <div className="ta">
      <SubTabs tabs={[{ href: "/org/dashboard", label: "Summary" }, { href: "/org/dashboard/reports", label: "Employee Reports" }, { href: "/admin", label: "Audit Logs" }]} />
      {children}
    </div>
  );
}
