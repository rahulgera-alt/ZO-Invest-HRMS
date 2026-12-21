import { getExitSettings } from "@/lib/exits";
import { ExitSettingsForm } from "@/components/exits/exit-ui";
import { exitAdmin } from "../shared";

export const metadata = { title: "Exits · Settings" };

export default async function ExitSettingsPage() {
  await exitAdmin();
  return (
    <>
      <div className="ta-head"><h2>Exit settings</h2></div>
      <ExitSettingsForm s={await getExitSettings()} />
    </>
  );
}
