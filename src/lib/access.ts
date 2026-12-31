import "server-only";
import { getCoreState } from "@/lib/api-store";
import type { Viewer } from "@/lib/auth/current";

export async function canViewRecords(v: Viewer, employeeId: string) {
  if (v.id === employeeId || v.isPeopleAdmin) return true;
  const { employees } = await getCoreState();
  const e = employees.find((x) => x.id === employeeId);
  return e?.managerId === v.id;
}

export async function approverFor(employeeId: string): Promise<{ assigneeId: string | null; assigneeRole: "admin" | null }> {
  const { employees } = await getCoreState();
  const e = employees.find((x) => x.id === employeeId);
  if (e?.managerId && e.managerId !== employeeId) {
    const m = employees.find((x) => x.id === e.managerId);
    if (m && m.status !== "exited") return { assigneeId: e.managerId, assigneeRole: null };
  }
  return { assigneeId: null, assigneeRole: "admin" };
}

export async function canDecide(v: Viewer, employeeId: string) {
  if (v.id === employeeId) return false;
  if (v.isPeopleAdmin) return true;
  const { employees } = await getCoreState();
  const e = employees.find((x) => x.id === employeeId);
  return e?.managerId === v.id;
}
