import { SubTabs } from "@/components/nav";

export default function LeaveAdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="ta">
      <SubTabs tabs={[
        { href: "/time/leave", label: "Leave Plans" }, { href: "/time/leave/types", label: "Leave Types" },
        { href: "/time/leave/balances", label: "Leave Balances" }, { href: "/time/leave/adjustments", label: "Initial Adjustments" },
      ]} />
      {children}
    </div>
  );
}
