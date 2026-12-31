"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { deptMap, getCoreState, locMap } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { isPreviewing } from "@/lib/target";
import { audit } from "@/lib/audit";
import { startOnboarding } from "@/lib/onboarding";
import { addDays, todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";

const txt = (max = 80) => z.string().trim().max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optDay = z.union([day, z.literal("")]);
const optId = z.string().min(1).nullable();

const Input = z.object({
  workCountry: txt(40).min(2), firstName: txt().min(1, "First name is required"), middleName: txt(), lastName: txt().min(1, "Last name is required"),
  displayName: txt(120).min(1, "Display name is required"), gender: z.enum(["Female", "Male", "Non-binary", "Prefer not to say"], { error: "Gender is required" }),
  dateOfBirth: day, nationality: txt(40), code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,6}-\d{3,6}$/, "Use the format ZOI-0005"),
  email: z.union([z.email("Enter a valid email").trim().toLowerCase(), z.literal("")]),
  phone: z.string().trim().max(20).regex(/^[+\d\s-]*$/, "Digits only"),
  personalEmail: z.union([z.email("Enter a valid email").trim().toLowerCase(), z.literal("")]),
  dateOfJoining: day, designation: txt(80).min(2, "Job title is required"), secondaryTitle: txt(80),
  timeType: z.enum(["full_time", "part_time"]), employmentType: z.enum(["full_time", "intern", "contract", "consultant"]),
  departmentId: z.string().min(1, "Department is required"), locationId: z.string().min(1, "Location is required"),
  managerId: optId, dottedManagerId: optId, probationDays: z.number().int().min(0).max(365), noticeDays: z.number().int().min(0).max(180),
  leavePlanId: optId, timePolicyId: optId, biometricId: txt(40), role: z.enum(["employee", "hr", "admin"]),
  payrollEnabled: z.boolean(), ctc: z.number().min(0).max(1e9).nullable(), ctcEffective: optDay,
  payFrequency: z.enum(["monthly"]), taxRegime: z.enum(["new", "old"]), pfEligible: z.boolean(), bonusInCtc: z.boolean(),
});
export type NewEmployee = z.infer<typeof Input>;
type Res = { ok?: string; error?: string; id?: string; field?: string };

export async function addEmployee(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  if (await isPreviewing(v)) return { error: "You are previewing someone else. Switch back to yourself to add employees." };
  const p = Input.safeParse(input);
  if (!p.success) { const i = p.error.issues[0]; return { error: i.message, field: String(i.path[0] ?? "") }; }
  const a = p.data;
  const today = todayIST();
  if (a.dateOfBirth >= today) return { error: "Date of birth must be in the past", field: "dateOfBirth" };
  if (a.dateOfBirth > addDays(today, -14 * 365)) return { error: "Check the date of birth: they would be under 14", field: "dateOfBirth" };
  if (a.payrollEnabled && !a.ctc) return { error: "Enter the annual salary or turn payroll off", field: "ctc" };
  const { employees, departments, locations } = await getCoreState();
  if (employees.some((e) => e.code === a.code)) return { error: `Employee number ${a.code} is already taken`, field: "code" };
  if (a.email && employees.some((e) => e.email?.toLowerCase() === a.email)) return { error: "Another employee already uses this work email", field: "email" };
  if (a.biometricId && employees.some((e) => e.biometricId === a.biometricId)) return { error: "Another employee already has this attendance number", field: "biometricId" };
  if (a.dottedManagerId && a.dottedManagerId === a.managerId) return { error: "The dotted-line manager can't be the reporting manager", field: "dottedManagerId" };

  const status = a.dateOfJoining > today ? "onboarding" : a.probationDays > 0 ? "probation" : "active";
  const probationEnd = a.probationDays > 0 ? addDays(a.dateOfJoining, a.probationDays) : null;
  const row = await backendJson<{ kekaEmployeeId: string; employeeNumber: string; displayName: string; email?: string }>("POST", "/api/hrms/employees", {
    employeeNumber: a.code, firstName: a.firstName, middleName: a.middleName || undefined, lastName: a.lastName, displayName: a.displayName,
    email: a.email || undefined, personalEmail: a.personalEmail || undefined, mobilePhone: a.phone || undefined, gender: a.gender, dateOfBirth: a.dateOfBirth,
    designation: a.designation, department: deptMap(departments).get(a.departmentId)?.name, location: locMap(locations).get(a.locationId)?.name,
    managerId: a.managerId, role: a.role, hrmsStatus: status, inProbation: status === "probation", employmentStatus: 0, employmentType: a.employmentType,
    joiningDate: a.dateOfJoining, leavePlanId: a.leavePlanId, timePolicyId: a.timePolicyId, cosecUserId: a.biometricId || undefined,
    meta: { source: "manual", workCountry: a.workCountry, middleName: a.middleName, nationality: a.nationality, secondaryTitle: a.secondaryTitle, timeType: a.timeType, dottedManagerId: a.dottedManagerId, probationDays: a.probationDays, probationEnd, noticeDays: a.noticeDays, compensation: a.payrollEnabled ? { ctc: a.ctc, effectiveFrom: a.ctcEffective || a.dateOfJoining, payFrequency: a.payFrequency, taxRegime: a.taxRegime, pfEligible: a.pfEligible, bonusInCtc: a.bonusInCtc } : null },
  });
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "employee", row.kekaEmployeeId, `Added ${row.displayName} (${row.employeeNumber}), joining ${fD(a.dateOfJoining)}`);
  if (!row.email) {
    await backendJson("POST", "/api/hrms/inbox", { kind: "people.missing_email", title: `Add sign-in email for ${row.displayName}`, body: "They can't sign in until their work email is on their profile and HR sets a password.", assigneeRole: "admin", subjectId: row.kekaEmployeeId, link: `/people/${row.kekaEmployeeId}?edit=1`, dedupeKey: `missing_email:${row.kekaEmployeeId}` });
  }
  const n = a.dateOfJoining >= today ? await startOnboarding(row.kekaEmployeeId, { id: v.id, name: v.name }) : 0;
  revalidatePath("/", "layout");
  return { ok: `${row.displayName} added as ${row.employeeNumber}.${n ? ` ${n} onboarding tasks assigned.` : ""}`, id: row.kekaEmployeeId };
}
