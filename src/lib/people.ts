import "server-only";
import { and, asc, eq, ilike, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import type { Viewer } from "@/lib/auth/current";

/**
 * Field visibility, decided in one place:
 * - Everyone signed in: directory card (name, code, title, department, location, manager, work email, DOJ).
 * - Self, their manager, HR/admin: also phone, personal email, birthday, employment type.
 * - HR/admin: also exited employees, role and import metadata.
 */
export type PersonCard = {
  id: number; code: string; name: string; firstName: string; lastName: string; email: string | null;
  designation: string | null; department: string | null; departmentId: number | null;
  location: string | null; locationId: number | null; managerId: number | null; managerName: string | null;
  status: t.Employee["status"]; dateOfJoining: string | null;
};
export type PersonPrivate = PersonCard & {
  phone: string | null; personalEmail: string | null; dateOfBirth: string | null; gender: string | null;
  employmentType: t.Employee["employmentType"]; exitDate: string | null;
};
export type PersonFull = PersonPrivate & { role: t.Employee["role"]; canSeePrivate: true };

const mgr = alias(t.employees, "mgr");

function baseSelect() {
  return {
    id: t.employees.id, code: t.employees.code, name: t.employees.displayName,
    firstName: t.employees.firstName, lastName: t.employees.lastName, email: t.employees.email,
    designation: t.employees.designation, department: t.departments.name, departmentId: t.employees.departmentId,
    location: t.locations.name, locationId: t.employees.locationId, managerId: t.employees.managerId,
    managerName: mgr.displayName, status: t.employees.status, dateOfJoining: t.employees.dateOfJoining,
    phone: t.employees.phone, personalEmail: t.employees.personalEmail, dateOfBirth: t.employees.dateOfBirth,
    gender: t.employees.gender, employmentType: t.employees.employmentType, exitDate: t.employees.exitDate,
    role: t.employees.role,
  };
}

function canSeePrivate(v: Viewer, p: { id: number; managerId: number | null }) {
  return v.isPeopleAdmin || v.id === p.id || p.managerId === v.id;
}

function shape(v: Viewer, r: Row): PersonCard | PersonPrivate | PersonFull {
  const card: PersonCard = {
    id: r.id, code: r.code, name: r.name, firstName: r.firstName, lastName: r.lastName, email: r.email,
    designation: r.designation, department: r.department, departmentId: r.departmentId, location: r.location,
    locationId: r.locationId, managerId: r.managerId, managerName: r.managerName, status: r.status,
    dateOfJoining: r.dateOfJoining,
  };
  if (!canSeePrivate(v, r)) return card;
  const priv: PersonPrivate = {
    ...card, phone: r.phone, personalEmail: r.personalEmail, dateOfBirth: r.dateOfBirth, gender: r.gender,
    employmentType: r.employmentType, exitDate: r.exitDate,
  };
  return v.isPeopleAdmin ? { ...priv, role: r.role, canSeePrivate: true } : priv;
}
async function rows(where?: SQL) {
  const db = await getDb();
  return db.select(baseSelect()).from(t.employees)
    .leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id))
    .leftJoin(t.locations, eq(t.employees.locationId, t.locations.id))
    .leftJoin(mgr, eq(t.employees.managerId, mgr.id))
    .where(where)
    .orderBy(asc(t.employees.displayName));
}
type Row = Awaited<ReturnType<typeof rows>>[number];

export type PeopleFilter = { q?: string; departmentId?: number; locationId?: number; status?: string };

export async function listPeople(v: Viewer, f: PeopleFilter = {}) {
  const where: SQL[] = [];
  if (!v.isPeopleAdmin || !f.status) where.push(ne(t.employees.status, "exited"));
  if (v.isPeopleAdmin && f.status) where.push(eq(t.employees.status, f.status as t.Employee["status"]));
  if (f.q) {
    const like = `%${f.q.trim()}%`;
    where.push(or(ilike(t.employees.displayName, like), ilike(t.employees.code, like), ilike(t.employees.email, like), ilike(t.employees.designation, like))!);
  }
  if (f.departmentId) where.push(eq(t.employees.departmentId, f.departmentId));
  if (f.locationId) where.push(eq(t.employees.locationId, f.locationId));
  const list = await rows(where.length ? and(...where) : undefined);
  return list.map((r) => shape(v, r));
}

export async function getPerson(v: Viewer, id: number) {
  const [r] = await rows(eq(t.employees.id, id));
  if (!r) return null;
  if (r.status === "exited" && !v.isPeopleAdmin) return null;
  return shape(v, r);
}

export async function directReports(v: Viewer, managerId: number) {
  const list = await rows(and(eq(t.employees.managerId, managerId), ne(t.employees.status, "exited")));
  return list.map((r) => shape(v, r));
}

export async function lookups() {
  const db = await getDb();
  const [departments, locations, managers] = await Promise.all([
    db.select().from(t.departments).orderBy(asc(t.departments.name)),
    db.select().from(t.locations).orderBy(asc(t.locations.name)),
    db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.displayName)),
  ]);
  return { departments, locations, managers };
}

/** Birthdays, work anniversaries and new joiners for the home page (next 30 days). */
export async function celebrations() {
  const db = await getDb();
  const rows = await db.select({ id: t.employees.id, name: t.employees.displayName, dob: t.employees.dateOfBirth, doj: t.employees.dateOfJoining })
    .from(t.employees).where(ne(t.employees.status, "exited"));
  const today = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  today.setHours(0, 0, 0, 0);
  const inDays = (iso: string) => {
    const [, m, d] = iso.split("-").map(Number);
    let next = new Date(today.getFullYear(), m - 1, d);
    if (next < today) next = new Date(today.getFullYear() + 1, m - 1, d);
    return Math.round((next.getTime() - today.getTime()) / 86400000);
  };
  const birthdays = rows.filter((r) => r.dob).map((r) => ({ ...r, days: inDays(r.dob!) })).filter((r) => r.days <= 30).sort((a, b) => a.days - b.days);
  const anniversaries = rows.filter((r) => r.doj && Number(r.doj.slice(0, 4)) < today.getFullYear())
    .map((r) => ({ ...r, days: inDays(r.doj!), years: today.getFullYear() - Number(r.doj!.slice(0, 4)) }))
    .filter((r) => r.days <= 30).sort((a, b) => a.days - b.days);
  const joiners = rows.filter((r) => r.doj && (today.getTime() - new Date(r.doj).getTime()) / 86400000 <= 45 && new Date(r.doj) <= today)
    .sort((a, b) => b.doj!.localeCompare(a.doj!));
  return { birthdays, anniversaries, joiners };
}

export async function headcount() {
  const db = await getDb();
  const rows = await db.select({ status: t.employees.status, n: sql<number>`count(*)::int` }).from(t.employees).groupBy(t.employees.status);
  const by = Object.fromEntries(rows.map((r) => [r.status, Number(r.n)])) as Record<string, number>;
  return { active: (by.active || 0) + (by.probation || 0) + (by.notice || 0) + (by.onboarding || 0), by };
}
