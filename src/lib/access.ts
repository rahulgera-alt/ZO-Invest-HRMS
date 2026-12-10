import "server-only";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { Viewer } from "@/lib/auth/current";

/** Can `v` see another employee's attendance and leave? Self, their direct manager, HR/admin. */
export async function canViewRecords(v: Viewer, employeeId: number) {
  if (v.id === employeeId || v.isPeopleAdmin) return true;
  const db = await getDb();
  const [e] = await db.select({ managerId: t.employees.managerId }).from(t.employees).where(eq(t.employees.id, employeeId));
  return e?.managerId === v.id;
}

/**
 * Who approves this employee's requests: their manager, unless the manager is the requester
 * themselves (or missing), in which case it goes to the admin queue.
 */
export async function approverFor(employeeId: number): Promise<{ assigneeId: number | null; assigneeRole: "admin" | null }> {
  const db = await getDb();
  const [e] = await db.select().from(t.employees).where(eq(t.employees.id, employeeId));
  if (e?.managerId && e.managerId !== employeeId) {
    const [m] = await db.select({ status: t.employees.status }).from(t.employees).where(eq(t.employees.id, e.managerId));
    if (m && m.status !== "exited") return { assigneeId: e.managerId, assigneeRole: null };
  }
  return { assigneeId: null, assigneeRole: "admin" };
}

/** May `v` approve a request raised by `employeeId`? Never your own. */
export async function canDecide(v: Viewer, employeeId: number) {
  if (v.id === employeeId) return false;
  if (v.isPeopleAdmin) return true;
  const db = await getDb();
  const [e] = await db.select({ managerId: t.employees.managerId }).from(t.employees).where(eq(t.employees.id, employeeId));
  return e?.managerId === v.id;
}
