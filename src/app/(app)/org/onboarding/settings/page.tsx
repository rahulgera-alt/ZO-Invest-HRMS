import { getOnboardingSettings } from "@/lib/onboarding";
import { OnbSettingsForm } from "@/components/onboarding/onb-ui";

export const metadata = { title: "Onboarding · Settings" };

export default async function OnbSettings() {
  return (<><div className="ta-head"><h2>Onboarding settings</h2></div><OnbSettingsForm s={await getOnboardingSettings()} /></>);
}
