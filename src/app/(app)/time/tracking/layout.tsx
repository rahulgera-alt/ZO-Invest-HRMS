import { SubTabs } from "@/components/nav";

export default function TrackingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="ta">
      <SubTabs tabs={[{ href: "/time/tracking", label: "Time Tracking Policy" }, { href: "/time/tracking/allocation", label: "Time Tracking Policy Allocation" }]} />
      {children}
    </div>
  );
}
