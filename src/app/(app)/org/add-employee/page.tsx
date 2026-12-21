import { asc, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { previewTarget } from "@/lib/target";
import { PreviewBlock } from "@/components/preview-block";
import { nextCode } from "@/lib/onboarding";
import { getExitSettings } from "@/lib/exits";
import { todayIST } from "@/lib/dates";
import { AddEmployeeWizard } from "@/components/people/add-employee";

export const metadata = { title: "Add new employee" };

/** Org → Dashboard → + New Employee (Keka's four-step Add New Employee). */
export default async function AddEmployeePage() {
  const v = await requirePeopleAdmin();
  const pv = await previewTarget(v);
  if (pv) return <PreviewBlock name={pv.displayName} page="Add employee" />;
  const db = await getDb();
  const [departments, locations, managers, plans, policies, code, xs] = await Promise.all([
    db.select({ id: t.departments.id, name: t.departments.name }).from(t.departments).orderBy(asc(t.departments.name)),
    db.select({ id: t.locations.id, name: t.locations.name }).from(t.locations).orderBy(asc(t.locations.name)),
    db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.displayName)),
    db.select({ id: t.leavePlans.id, name: t.leavePlans.name, d: t.leavePlans.isDefault }).from(t.leavePlans).orderBy(asc(t.leavePlans.name)),
    db.select({ id: t.timePolicies.id, name: t.timePolicies.name, d: t.timePolicies.isDefault }).from(t.timePolicies).orderBy(asc(t.timePolicies.name)),
    nextCode(), getExitSettings(),
  ]);
  return (
    <AddEmployeeWizard lk={{
      code, today: todayIST(), departments, locations, managers, noticeDays: xs.noticeDays,
      leavePlans: plans.map((p) => ({ id: p.id, name: p.name, isDefault: !!p.d })), timePolicies: policies.map((p) => ({ id: p.id, name: p.name, isDefault: !!p.d })),
    }} />
  );
}
