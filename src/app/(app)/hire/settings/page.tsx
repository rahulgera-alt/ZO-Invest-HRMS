import { requirePeopleAdmin } from "@/lib/auth/current";
import { getHireSettings } from "@/lib/hire";
import { HireSettingsForm } from "@/components/hire/hire-ui";

export const metadata = { title: "Hire · Settings" };

export default async function HireSettings() {
  await requirePeopleAdmin();
  const s = await getHireSettings();
  return <><div className="ta-head"><h2>Hire settings</h2></div><HireSettingsForm s={s} /></>;
}
