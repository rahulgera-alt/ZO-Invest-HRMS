import { requireViewer } from "@/lib/auth/current";
import { isPreviewing } from "@/lib/target";
import { closeDueExits } from "@/lib/exits";
import { SubTabs } from "@/components/nav";

/** Org → Exits (Keka). HR sees every tab; a manager reaches only an exit's details from the Inbox. */
export default async function ExitsLayout({ children }: { children: React.ReactNode }) {
  const v = await requireViewer();
  await closeDueExits();
  const admin = v.isPeopleAdmin && !(await isPreviewing(v));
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
