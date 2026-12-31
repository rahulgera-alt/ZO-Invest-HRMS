import "server-only";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { accessOf, type Viewer } from "@/lib/auth/current";
import { canViewRecords } from "@/lib/access";
import { getCoreState } from "@/lib/api-store";

export async function resolveTarget(v: Viewer, emp?: string) {
  let id = emp?.trim() || v.id;
  if (!emp?.trim()) {
    const remembered = await previewTarget(v);
    if (remembered) id = remembered.id;
  }
  if (!(await canViewRecords(v, id))) redirect("/?denied=1");
  const { employees } = await getCoreState();
  const e = employees.find((x) => x.id === id);
  if (!e) redirect("/me/attendance");
  const active = employees.filter((x) => x.status !== "exited").sort((a, b) => a.displayName.localeCompare(b.displayName));
  const choices = v.isPeopleAdmin
    ? active.map((x) => ({ id: x.id, name: x.displayName }))
    : v.isManager
      ? employees.filter((x) => x.managerId === v.id || x.id === v.id).sort((a, b) => a.displayName.localeCompare(b.displayName)).map((x) => ({ id: x.id, name: x.displayName }))
      : [];
  return { emp: e, self: e.id === v.id, choices };
}

export const VIEW_AS_COOKIE = "hrms_viewas";
export async function viewAsCookie() {
  return (await cookies()).get(VIEW_AS_COOKIE)?.value?.trim() || null;
}

export async function previewTarget(v: Viewer) {
  const id = await viewAsCookie();
  if (!id || id === v.id) return null;
  const { employees } = await getCoreState();
  const e = employees.find((x) => x.id === id);
  if (!e || e.status === "exited") return null;
  if (!(await canViewRecords(v, id))) return null;
  return e;
}

export async function isPreviewing(v: Viewer) {
  return !!(await previewTarget(v));
}

export async function previewViewer(v: Viewer): Promise<Viewer | null> {
  const e = await previewTarget(v);
  if (!e) return null;
  const a = await accessOf(e.id);
  return { id: e.id, code: e.code, name: e.displayName, email: e.email, role: e.role, isManager: a.isManager, isPeopleAdmin: a.isPeopleAdmin, via: v.via };
}

export async function viewChoices(v: Viewer) {
  if (!v.isPeopleAdmin && !v.isManager) return [];
  const { employees } = await getCoreState();
  return v.isPeopleAdmin
    ? employees.filter((x) => x.status !== "exited").sort((a, b) => a.displayName.localeCompare(b.displayName)).map((x) => ({ id: x.id, name: x.displayName }))
    : employees.filter((x) => x.managerId === v.id || x.id === v.id).sort((a, b) => a.displayName.localeCompare(b.displayName)).map((x) => ({ id: x.id, name: x.displayName }));
}
