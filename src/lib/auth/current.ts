import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { eq, and, ne, count } from "drizzle-orm";
import { getDb, t } from "@/db";
import { readSession } from "./session";

export type Viewer = {
  id: number;
  code: string;
  name: string;
  email: string | null;
  role: "employee" | "hr" | "admin";
  isManager: boolean;
  /** HR and admins manage people data. */
  isPeopleAdmin: boolean;
  via: "password" | "dev";
};

/**
 * The Data Access Layer entry point: every page and action asks this who is signed in.
 * Role and status are re-read from the database on each request, so a role change or an
 * exit takes effect immediately, whatever the session cookie says.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const s = await readSession();
  if (!s) return null;
  const db = await getDb();
  const [e] = await db.select().from(t.employees).where(eq(t.employees.id, s.eid));
  if (!e || e.status === "exited") return null;
  const [{ n }] = await db
    .select({ n: count() })
    .from(t.employees)
    .where(and(eq(t.employees.managerId, e.id), ne(t.employees.status, "exited")));
  return {
    id: e.id,
    code: e.code,
    name: e.displayName,
    email: e.email,
    role: e.role,
    isManager: Number(n) > 0,
    isPeopleAdmin: e.role === "admin" || e.role === "hr",
    via: s.via,
  };
});

export async function requireViewer(): Promise<Viewer> {
  const v = await getViewer();
  if (!v) redirect("/login");
  return v;
}

/** What another employee would see in the menus (used by "View as" previews). */
export async function accessOf(employeeId: number) {
  const db = await getDb();
  const [e] = await db.select({ role: t.employees.role }).from(t.employees).where(eq(t.employees.id, employeeId));
  const [{ n }] = await db.select({ n: count() }).from(t.employees).where(and(eq(t.employees.managerId, employeeId), ne(t.employees.status, "exited")));
  return { isManager: Number(n) > 0, isPeopleAdmin: e?.role === "admin" || e?.role === "hr" };
}

export async function requirePeopleAdmin(): Promise<Viewer> {
  const v = await requireViewer();
  if (!v.isPeopleAdmin) redirect("/?denied=1");
  return v;
}
