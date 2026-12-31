import "server-only";
import { deptMap, empMap, getCoreState, locMap } from "@/lib/api-store";
import type * as T from "@/lib/types";
import type { Viewer } from "@/lib/auth/current";

export type PersonCard = {
  id: string; code: string; name: string; firstName: string; lastName: string; email: string | null;
  designation: string | null; department: string | null; departmentId: string | null;
  location: string | null; locationId: string | null; managerId: string | null; managerName: string | null;
  status: T.Employee["status"]; dateOfJoining: string | null;
};
export type PersonPrivate = PersonCard & {
  phone: string | null; personalEmail: string | null; dateOfBirth: string | null; gender: string | null;
  employmentType: T.Employee["employmentType"]; exitDate: string | null;
};
export type PersonFull = PersonPrivate & { role: T.Employee["role"]; canSeePrivate: true };

function canSeePrivate(v: Viewer, p: { id: string; managerId: string | null }) {
  return v.isPeopleAdmin || v.id === p.id || p.managerId === v.id;
}

function shape(v: Viewer, r: T.Employee, dm: Map<string, T.Department>, lm: Map<string, T.Location>, em: Map<string, T.Employee>): PersonCard | PersonPrivate | PersonFull {
  const card: PersonCard = {
    id: r.id, code: r.code, name: r.displayName, firstName: r.firstName, lastName: r.lastName, email: r.email,
    designation: r.designation,
    department: r.departmentId ? dm.get(r.departmentId)?.name ?? null : null,
    departmentId: r.departmentId,
    location: r.locationId ? lm.get(r.locationId)?.name ?? null : null,
    locationId: r.locationId,
    managerId: r.managerId,
    managerName: r.managerId ? em.get(r.managerId)?.displayName ?? null : null,
    status: r.status,
    dateOfJoining: r.dateOfJoining,
  };
  if (!canSeePrivate(v, r)) return card;
  const priv: PersonPrivate = {
    ...card, phone: r.phone, personalEmail: r.personalEmail, dateOfBirth: r.dateOfBirth, gender: r.gender,
    employmentType: r.employmentType, exitDate: r.exitDate,
  };
  return v.isPeopleAdmin ? { ...priv, role: r.role, canSeePrivate: true } : priv;
}

export type PeopleFilter = { q?: string; departmentId?: string; locationId?: string; status?: string };

export async function listPeople(v: Viewer, f: PeopleFilter = {}) {
  const { employees, departments, locations } = await getCoreState();
  const dm = deptMap(departments), lm = locMap(locations), em = empMap(employees);
  const q = f.q?.trim().toLowerCase() ?? "";
  return employees
    .filter((e) => (!v.isPeopleAdmin || !f.status ? e.status !== "exited" : e.status === f.status))
    .filter((e) => !f.departmentId || e.departmentId === f.departmentId)
    .filter((e) => !f.locationId || e.locationId === f.locationId)
    .filter((e) => !q || [e.displayName, e.code, e.email, e.designation].some((x) => x?.toLowerCase().includes(q)))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .map((r) => shape(v, r, dm, lm, em));
}

export async function getPerson(v: Viewer, id: string) {
  const { employees, departments, locations } = await getCoreState();
  const r = employees.find((e) => e.id === id);
  if (!r || (r.status === "exited" && !v.isPeopleAdmin)) return null;
  return shape(v, r, deptMap(departments), locMap(locations), empMap(employees));
}

export async function directReports(v: Viewer, managerId: string) {
  const { employees, departments, locations } = await getCoreState();
  const dm = deptMap(departments), lm = locMap(locations), em = empMap(employees);
  return employees
    .filter((e) => e.managerId === managerId && e.status !== "exited")
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .map((r) => shape(v, r, dm, lm, em));
}

export async function lookups() {
  const { employees, departments, locations } = await getCoreState();
  return {
    departments: [...departments].sort((a, b) => a.name.localeCompare(b.name)),
    locations: [...locations].sort((a, b) => a.name.localeCompare(b.name)),
    managers: employees.filter((e) => e.status !== "exited").sort((a, b) => a.displayName.localeCompare(b.displayName)).map((e) => ({ id: e.id, name: e.displayName })),
  };
}

export async function celebrations() {
  const { employees } = await getCoreState();
  const rows = employees.filter((e) => e.status !== "exited").map((e) => ({ id: e.id, name: e.displayName, dob: e.dateOfBirth, doj: e.dateOfJoining }));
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
  const { employees } = await getCoreState();
  const by: Record<string, number> = {};
  for (const e of employees) by[e.status] = (by[e.status] ?? 0) + 1;
  return { active: (by.active || 0) + (by.probation || 0) + (by.notice || 0) + (by.onboarding || 0), by };
}
