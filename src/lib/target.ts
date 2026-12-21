import "server-only";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { asc, eq, ne, or } from "drizzle-orm";
import { getDb, t } from "@/db";
import { accessOf, type Viewer } from "@/lib/auth/current";
import { canViewRecords } from "@/lib/access";

/** Resolve whose attendance/leave a Me page shows: ?emp= for managers (their reports) and HR/admin (anyone). */
export async function resolveTarget(v: Viewer, emp?: string) {
  let id = Number(emp) || v.id;
  if (!Number(emp)) {
    // "View as" choice remembered in a cookie, so it sticks across Home and the Me pages.
    const remembered = await previewTarget(v);
    if (remembered) id = remembered.id;
  }
  if (!(await canViewRecords(v, id))) redirect("/?denied=1");
  const db = await getDb();
  const [e] = await db.select().from(t.employees).where(eq(t.employees.id, id));
  if (!e) redirect("/me/attendance");
  const choices = v.isPeopleAdmin
    ? await db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.displayName))
    : v.isManager
      ? await db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(or(eq(t.employees.managerId, v.id), eq(t.employees.id, v.id))).orderBy(asc(t.employees.displayName))
      : [];
  return { emp: e, self: e.id === v.id, choices };
}

export const VIEW_AS_COOKIE = "hrms_viewas";
export async function viewAsCookie() {
  return Number((await cookies()).get(VIEW_AS_COOKIE)?.value) || null;
}

/**
 * The person being previewed through "View as", or null. One rule for every page and the menus:
 * the cookie must name someone else who still exists, has not exited, and whose records this
 * viewer may open. A stale cookie (deleted or exited person) is ignored, never half-applied.
 */
export async function previewTarget(v: Viewer) {
  const id = await viewAsCookie();
  if (!id || id === v.id) return null;
  const db = await getDb();
  const [e] = await db.select().from(t.employees).where(eq(t.employees.id, id));
  if (!e || e.status === "exited") return null;
  if (!(await canViewRecords(v, id))) return null;
  return e;
}

/** True while an admin/manager is previewing someone else (admin-only buttons are hidden then). */
export async function isPreviewing(v: Viewer) {
  return !!(await previewTarget(v));
}

/**
 * While previewing, the person being previewed as a Viewer, so pages can show exactly their data
 * (their inbox, their notifications). Read-only: actions still run as the signed-in user.
 */
export async function previewViewer(v: Viewer): Promise<Viewer | null> {
  const e = await previewTarget(v);
  if (!e) return null;
  const a = await accessOf(e.id);
  return { id: e.id, code: e.code, name: e.displayName, email: e.email, role: e.role, isManager: a.isManager, isPeopleAdmin: a.isPeopleAdmin, via: v.via };
}

/** People this viewer may open in "View as": everyone for HR/admin, direct reports for managers. */
export async function viewChoices(v: Viewer) {
  if (!v.isPeopleAdmin && !v.isManager) return [];
  const db = await getDb();
  return v.isPeopleAdmin
    ? db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.displayName))
    : db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(or(eq(t.employees.managerId, v.id), eq(t.employees.id, v.id))).orderBy(asc(t.employees.displayName));
}
