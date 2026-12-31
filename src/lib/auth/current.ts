import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { backendData, BackendError } from "@/lib/backend";
import { getCoreState } from "@/lib/api-store";
import { readSessionToken } from "./session";

export type Viewer = {
  id: string;
  code: string;
  name: string;
  email: string | null;
  role: "employee" | "hr" | "admin";
  isManager: boolean;
  isPeopleAdmin: boolean;
  via: "password" | "dev";
};

/**
 * Validates the backend JWT cookie directly against the Express + MongoDB backend on every request,
 * so role changes or exits take effect immediately.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const token = await readSessionToken();
  if (!token) return null;
  try {
    return await backendData<Viewer>("/api/hrms/auth/viewer", { tokenOverride: token });
  } catch (err) {
    if (err instanceof BackendError && (err.status === 401 || err.status === 403)) return null;
    throw err;
  }
});

export async function requireViewer(): Promise<Viewer> {
  const v = await getViewer();
  if (!v) redirect("/login");
  return v;
}

export async function accessOf(employeeId: string) {
  const core = await getCoreState();
  const e = core.employees.find((x) => x.id === employeeId);
  const n = core.employees.filter((x) => x.managerId === employeeId && x.status !== "exited").length;
  return { isManager: n > 0, isPeopleAdmin: e?.role === "admin" || e?.role === "hr" };
}

export async function requirePeopleAdmin(): Promise<Viewer> {
  const v = await requireViewer();
  if (!v.isPeopleAdmin) redirect("/?denied=1");
  return v;
}
