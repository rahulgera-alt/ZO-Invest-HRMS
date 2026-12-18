import { asc } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { leavePlans } from "@/lib/leave";
import type { LeaveKind } from "@/lib/leave-plan-rules";
import { AddLeaveType, LeaveTypesTable } from "@/components/time/leave-admin-ui";

export const metadata = { title: "Leave Types" };

export default async function LeaveTypes() {
  await requirePeopleAdmin();
  const db = await getDb();
  const [types, plans] = await Promise.all([db.select().from(t.leaveTypes).orderBy(asc(t.leaveTypes.sort), asc(t.leaveTypes.name)), leavePlans()]);
  return (
    <>
      <div className="ta-head"><div><h2>Leave types</h2><p className="muted tp-subt">The leave types used in your organization. Quotas are set in each leave plan.</p></div><AddLeaveType /></div>
      <LeaveTypesTable rows={types.map((x) => ({ id: x.id, name: x.name, code: x.code, kind: x.kind as LeaveKind, policy: x.policy ?? "", active: !!x.active, plans: plans.filter((p) => p.types.some((y) => y.type.id === x.id)).map((p) => p.name) }))} />
    </>
  );
}
