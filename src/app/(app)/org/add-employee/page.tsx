import { getCoreState, getTimeLeaveState } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { previewTarget } from "@/lib/target";
import { PreviewBlock } from "@/components/preview-block";
import { nextCode } from "@/lib/onboarding";
import { getExitSettings } from "@/lib/exits";
import { todayIST } from "@/lib/dates";
import { AddEmployeeWizard } from "@/components/people/add-employee";

export const metadata = { title: "Add new employee" };

export default async function AddEmployeePage() {
  const v = await requirePeopleAdmin();
  const pv = await previewTarget(v);
  if (pv) return <PreviewBlock name={pv.displayName} page="Add employee" />;
  const [core, tl, code, xs] = await Promise.all([getCoreState(), getTimeLeaveState(), nextCode(), getExitSettings()]);
  const departments = [...core.departments].sort((a, b) => a.name.localeCompare(b.name)).map((d) => ({ id: d.id, name: d.name }));
  const locations = [...core.locations].sort((a, b) => a.name.localeCompare(b.name)).map((l) => ({ id: l.id, name: l.name }));
  const managers = core.employees.filter((e) => e.status !== "exited").sort((a, b) => a.displayName.localeCompare(b.displayName)).map((e) => ({ id: e.id, name: e.displayName }));
  const leavePlans = [...tl.leavePlans].sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ id: p.id, name: p.name, isDefault: !!p.isDefault }));
  const timePolicies = [...tl.timePolicies].sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ id: p.id, name: p.name, isDefault: !!p.isDefault }));
  return (
    <AddEmployeeWizard lk={{
      code, today: todayIST(), departments, locations, managers, noticeDays: xs.noticeDays,
      leavePlans, timePolicies,
    }} />
  );
}
