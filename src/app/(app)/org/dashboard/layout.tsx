import { requirePeopleAdmin } from "@/lib/auth/current";
import { previewTarget } from "@/lib/target";
import { PreviewBlock } from "@/components/preview-block";
import { SubTabs } from "@/components/nav";

/** Org → Dashboard (Keka): Summary, Employee Reports, Audit Logs. HR only. */
export default async function OrgDashLayout({ children }: { children: React.ReactNode }) {
  const v = await requirePeopleAdmin();
  const pv = await previewTarget(v);
  if (pv) return <PreviewBlock name={pv.displayName} page="Org Dashboard" />;
  return (
    <div className="ta">
      <SubTabs tabs={[{ href: "/org/dashboard", label: "Summary" }, { href: "/org/dashboard/reports", label: "Employee Reports" }, { href: "/admin", label: "Audit Logs" }]} />
      {children}
    </div>
  );
}
