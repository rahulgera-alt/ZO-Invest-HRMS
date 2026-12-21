import { requirePeopleAdmin } from "@/lib/auth/current";
import { previewTarget } from "@/lib/target";
import { PreviewBlock } from "@/components/preview-block";
import { startDueJoiners } from "@/lib/onboarding";
import { SubTabs } from "@/components/nav";

/** Org → Onboarding (Keka): Preboarding, New Joiners, Past Offers, Onboarding Tasks, Task Templates, Background Verification, Archived, Settings. HR only. */
export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const v = await requirePeopleAdmin();
  const pv = await previewTarget(v);
  if (pv) return <PreviewBlock name={pv.displayName} page="Onboarding" />;
  await startDueJoiners();
  return (
    <div className="ta">
      <SubTabs tabs={[
        { href: "/org/onboarding", label: "Preboarding" }, { href: "/org/onboarding/joiners", label: "New Joiners" }, { href: "/org/onboarding/offers", label: "Past Offers" },
        { href: "/org/onboarding/tasks", label: "Onboarding Tasks" }, { href: "/org/onboarding/templates", label: "Task Templates" },
        { href: "/org/onboarding/bgv", label: "Background Verification" }, { href: "/org/onboarding/archived", label: "Archived" }, { href: "/org/onboarding/settings", label: "Settings" },
      ]} />
      {children}
    </div>
  );
}
