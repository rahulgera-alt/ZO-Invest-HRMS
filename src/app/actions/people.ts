"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { deptMap, getCoreState, locMap } from "@/lib/api-store";
import type * as T from "@/lib/types";
import { requireViewer, requirePeopleAdmin } from "@/lib/auth/current";
import { audit, diff } from "@/lib/audit";
import { autoClose } from "@/lib/inbox";
import { nextCode, startOnboarding } from "@/lib/onboarding";

export type FormState = { ok?: string; error?: string; fieldErrors?: Record<string, string[] | undefined>; values?: Record<string, string> } | undefined;

const opt = z.string().trim().max(200).transform((s) => s || null);
const optDate = z.string().trim().transform((s) => s || null).refine((s) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s), "Use a valid date");
const optId = z.string().trim().transform((s) => s || null);
const phone = z.string().trim().max(20).transform((s) => s || null).refine((s) => !s || /^[+\d][\d\s-]{6,}$/.test(s), "Enter a valid phone number");
const personalEmail = z.string().trim().max(200).transform((s) => s || null).refine((s) => !s || z.email().safeParse(s).success, "Enter a valid email");
const workEmail = z.string().trim().toLowerCase().max(200).transform((s) => s || null).refine((s) => !s || z.email().safeParse(s).success, "Enter a valid email");

const SelfFields = z.object({ phone, personalEmail });
const AdminFields = z.object({
  firstName: z.string().trim().min(1, "Required").max(80), lastName: z.string().trim().max(80),
  email: workEmail, phone, personalEmail, designation: opt, departmentId: optId, locationId: optId, managerId: optId,
  role: z.enum(["employee", "hr", "admin"]), status: z.enum(["onboarding", "probation", "active", "notice", "exited"]),
  employmentType: z.enum(["full_time", "intern", "contract", "consultant"]),
  dateOfJoining: optDate, dateOfBirth: optDate, exitDate: optDate, gender: opt,
});

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));

export async function updatePerson(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requireViewer();
  const id = String(fd.get("id") ?? "").trim();
  const { employees, departments, locations } = await getCoreState();
  const before = employees.find((e) => e.id === id);
  if (!before) return { error: "Employee not found." };
  const isSelf = v.id === id;
  if (!v.isPeopleAdmin && !isSelf) return { error: "You can only edit your own profile." };
  const values = form(fd);
  const parsed = (v.isPeopleAdmin ? AdminFields : SelfFields).safeParse(values);
  if (!parsed.success) return { values, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>, error: "Please fix the highlighted fields." };
  const data = parsed.data as Partial<T.Employee>;

  const apiPayload: Record<string, unknown> = {
    mobilePhone: data.phone ?? undefined,
    personalEmail: data.personalEmail ?? undefined,
  };

  if (v.isPeopleAdmin) {
    const a = parsed.data as z.infer<typeof AdminFields>;
    if (a.managerId === id) return { values, fieldErrors: { managerId: ["Someone can't report to themselves"] } };
    if (a.managerId) {
      let cur: string | null = a.managerId;
      for (let i = 0; cur && i < 50; i++) {
        if (cur === id) return { values, fieldErrors: { managerId: ["That would create a reporting loop"] } };
        cur = employees.find((e) => e.id === cur)?.managerId ?? null;
      }
    }
    if (isSelf && a.role !== "admin" && before.role === "admin") return { values, fieldErrors: { role: ["You can't remove your own admin access"] } };
    if (a.email && employees.some((e) => e.id !== id && e.email?.toLowerCase() === a.email)) return { values, fieldErrors: { email: ["Another employee already uses this email"] } };
    data.displayName = `${a.firstName} ${a.lastName}`.trim();
    Object.assign(apiPayload, {
      firstName: a.firstName, lastName: a.lastName, displayName: data.displayName,
      email: a.email ?? undefined, designation: a.designation ?? undefined,
      department: a.departmentId ? deptMap(departments).get(a.departmentId)?.name : undefined,
      location: a.locationId ? locMap(locations).get(a.locationId)?.name : undefined,
      managerId: a.managerId, role: a.role, hrmsStatus: a.status, employmentType: a.employmentType,
      joiningDate: a.dateOfJoining ?? undefined, dateOfBirth: a.dateOfBirth ?? undefined,
      exitDate: a.exitDate === null ? null : a.exitDate, gender: a.gender ?? undefined,
    });
  }

  const changes = diff(before as unknown as Record<string, unknown>, data as Record<string, unknown>);
  if (!Object.keys(changes).length) return { values, ok: "No changes to save." };
  await backendJson("PATCH", `/api/hrms/employees/${encodeURIComponent(id)}`, apiPayload);
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "employee", id, `Updated ${before.displayName}: ${Object.keys(changes).join(", ")}`, changes);
  if (data.email) await autoClose(`missing_email:${id}`, v.id, "Email added");
  revalidatePath("/", "layout");
  return { values, ok: "Saved." };
}

export async function createPerson(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requirePeopleAdmin();
  const values = form(fd);
  const parsed = AdminFields.safeParse(values);
  if (!parsed.success) return { values, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>, error: "Please fix the highlighted fields." };
  const a = parsed.data;
  const { employees, departments, locations } = await getCoreState();
  if (a.email && employees.some((e) => e.email?.toLowerCase() === a.email)) return { values, fieldErrors: { email: ["Another employee already uses this email"] } };
  const row = await backendJson<{ kekaEmployeeId: string; employeeNumber: string; displayName: string; email?: string }>("POST", "/api/hrms/employees", {
    employeeNumber: await nextCode(), firstName: a.firstName, lastName: a.lastName, displayName: `${a.firstName} ${a.lastName}`.trim(),
    email: a.email ?? undefined, mobilePhone: a.phone ?? undefined, personalEmail: a.personalEmail ?? undefined,
    designation: a.designation ?? undefined,
    department: a.departmentId ? deptMap(departments).get(a.departmentId)?.name : undefined,
    location: a.locationId ? locMap(locations).get(a.locationId)?.name : undefined,
    managerId: a.managerId, role: a.role, hrmsStatus: a.status, inProbation: a.status === "probation",
    employmentStatus: a.status === "exited" ? 1 : 0, employmentType: a.employmentType,
    joiningDate: a.dateOfJoining ?? undefined, dateOfBirth: a.dateOfBirth ?? undefined, exitDate: a.exitDate ?? undefined, gender: a.gender ?? undefined,
    meta: { source: "manual" },
  });
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "employee", row.kekaEmployeeId, `Added ${row.displayName} (${row.employeeNumber})`);
  if (!row.email) {
    await backendJson("POST", "/api/hrms/inbox", { kind: "people.missing_email", title: `Add sign-in email for ${row.displayName}`, body: "They can't sign in until their sign-in email is on their profile and HR sets a password.", assigneeRole: "admin", subjectId: row.kekaEmployeeId, link: `/people/${row.kekaEmployeeId}?edit=1`, dedupeKey: `missing_email:${row.kekaEmployeeId}` });
  }
  if (a.status === "onboarding") await startOnboarding(row.kekaEmployeeId, { id: v.id, name: v.name });
  revalidatePath("/", "layout");
  redirect(`/people/${row.kekaEmployeeId}`);
}

const NamedThing = z.object({ name: z.string().trim().min(2, "At least 2 characters").max(80) });

export async function addDepartment(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requirePeopleAdmin();
  const p = NamedThing.safeParse({ name: fd.get("name") });
  if (!p.success) return { fieldErrors: z.flattenError(p.error).fieldErrors as Record<string, string[]> };
  const { departments } = await getCoreState();
  if (departments.some((d) => d.name.toLowerCase() === p.data.name.toLowerCase())) return { error: "That department already exists." };
  const row = await backendJson<{ externalId: string; name: string }>("POST", "/api/hrms/lookups/departments", { name: p.data.name });
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "department", row.externalId, `Added department ${row.name}`);
  revalidatePath("/admin");
  return { ok: `Added ${row.name}.` };
}

export async function addLocation(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requirePeopleAdmin();
  const p = NamedThing.safeParse({ name: fd.get("name") });
  if (!p.success) return { fieldErrors: z.flattenError(p.error).fieldErrors as Record<string, string[]> };
  const { locations } = await getCoreState();
  if (locations.some((d) => d.name.toLowerCase() === p.data.name.toLowerCase())) return { error: "That location already exists." };
  const row = await backendJson<{ externalId: string; name: string }>("POST", "/api/hrms/lookups/locations", { name: p.data.name, city: p.data.name });
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "location", row.externalId, `Added location ${row.name}`);
  revalidatePath("/admin");
  return { ok: `Added ${row.name}.` };
}
