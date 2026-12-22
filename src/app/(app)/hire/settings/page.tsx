import { requirePeopleAdmin } from "@/lib/auth/current";
import { getHireSettings } from "@/lib/hire";
import { HireSettingsForm, type SettingsKey } from "@/components/hire/hire-ui";
import { Head, SideList } from "@/components/hire/parts";

export const metadata = { title: "Hire · Settings" };

const PAGES: [SettingsKey, string, string][] = [
  ["flow", "Hiring Flows", "The stages a candidate goes through. New jobs start with this flow, and each job can change its own."],
  ["scorecard", "Scorecard", "Scorecards help to create a structured hiring process and ensure that every candidate is assessed accurately"],
  ["reasons", "Archive Reasons", "The reasons a recruiter can pick when archiving a candidate"],
  ["sources", "Sources", "Where candidates come from. Used on candidate profiles, insights and reports."],
  ["dup", "Duplication & Reapplication", "How repeat applications are handled"],
  ["jobid", "Job ID", "How new jobs are numbered"],
];

/** Keka's Hire settings: grouped menu on the left, one setting per page. */
export default async function HireSettings({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  await requirePeopleAdmin();
  const [{ s: key }, s] = await Promise.all([searchParams, getHireSettings()]);
  const cur = PAGES.find(([k]) => k === key) ?? PAGES[0];
  return (
    <div className="kq-split kq-set">
      <SideList label="Hire settings" groups={[
        { title: "Organization", items: [{ href: "/hire/refer", label: "Internal Jobs & Referrals" }] },
        { title: "Hiring", items: PAGES.map(([k, label]) => ({ href: `/hire/settings?s=${k}`, label, on: k === cur[0] })) },
      ]} />
      <div><Head title={cur[1]} sub={cur[2]} /><HireSettingsForm key={cur[0]} s={s} section={cur[0]} /></div>
    </div>
  );
}
