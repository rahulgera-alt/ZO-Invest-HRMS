import { requireViewer } from "@/lib/auth/current";
import { previewTarget } from "@/lib/target";
import { PreviewBlock } from "@/components/preview-block";
import { closeDueExits } from "@/lib/exits";
import { SubTabs } from "@/components/nav";

/** Org → Exits (Keka). HR sees every tab; a manager reaches only an exit's details from the Inbox. */
export default async function ExitsLayout({ children }: { children: React.ReactNode }) {
  const v = await requireViewer();
  await closeDueExits();
  const pv = await previewTarget(v);
  if (v.isPeopleAdmin && pv) return <PreviewBlock name={pv.displayName} page="Exits" />;
  const admin = v.isPeopleAdmin;
  return (
    <div className="ta">
      {admin ? <SubTabs tabs={[
        { href: "/org/exits", label: "Summary" }, { href: "/org/exits/process", label: "Exit Process" }, { href: "/org/exits/reverted", label: "Reverted Exits" },
        { href: "/org/exits/tasks", label: "Task Tracking" }, { href: "/org/exits/templates", label: "Task Templates" }, { href: "/org/exits/survey", label: "Exit Survey" },
        { href: "/org/exits/settings", label: "Exit Settings" },
      ]} /> : null}
      {children}
    </div>
  );
}
