import { requirePeopleAdmin } from "@/lib/auth/current";
import { isPreviewing } from "@/lib/target";
import { redirect } from "next/navigation";
import { startDueJoiners } from "@/lib/onboarding";
import { SubTabs } from "@/components/nav";

/** Org → Onboarding (Keka): Preboarding, New Joiners, Onboarding Tasks, Task Templates, Settings. HR only. */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const v = await requirePeopleAdmin();
  if (await isPreviewing(v)) redirect("/");
  await startDueJoiners();
  return (
    <div className="ta">
      <SubTabs tabs={[
        { href: "/org/onboarding", label: "Preboarding" }, { href: "/org/onboarding/joiners", label: "New Joiners" },
        { href: "/org/onboarding/tasks", label: "Onboarding Tasks" }, { href: "/org/onboarding/templates", label: "Task Templates" }, { href: "/org/onboarding/settings", label: "Settings" },
      ]} />
      {children}
    </div>
  );
}
