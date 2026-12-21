"use server";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { isPreviewing } from "@/lib/target";
import { audit } from "@/lib/audit";
import { startOnboarding } from "@/lib/onboarding";
import { addDays, todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";

/** Keka's Add New Employee wizard: Basic details, Job details, Work details, Compensation, saved in one go. */

const txt = (max = 80) => z.string().trim().max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optDay = z.union([day, z.literal("")]);
const optId = z.number().int().positive().nullable();

const Input = z.object({
  // 1. Basic details
  workCountry: txt(40).min(2),
  firstName: txt().min(1, "First name is required"),
  middleName: txt(),
  lastName: txt().min(1, "Last name is required"),
  displayName: txt(120).min(1, "Display name is required"),
  gender: z.enum(["Female", "Male", "Non-binary", "Prefer not to say"], { error: "Gender is required" }),
  dateOfBirth: day,
  nationality: txt(40),
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,6}-\d{3,6}$/, "Use the format ZOI-0005"),
  email: z.union([z.email("Enter a valid email").trim().toLowerCase(), z.literal("")]),
  phone: z.string().trim().max(20).regex(/^[+\d\s-]*$/, "Digits only"),
  personalEmail: z.union([z.email("Enter a valid email").trim().toLowerCase(), z.literal("")]),
  // 2. Job details
  dateOfJoining: day,
  designation: txt(80).min(2, "Job title is required"),
  secondaryTitle: txt(80),
  timeType: z.enum(["full_time", "part_time"]),
  employmentType: z.enum(["full_time", "intern", "contract", "consultant"]),
  departmentId: z.number().int().positive({ error: "Department is required" }),
  locationId: z.number().int().positive({ error: "Location is required" }),
  managerId: optId,
  dottedManagerId: optId,
  probationDays: z.number().int().min(0).max(365),
  noticeDays: z.number().int().min(0).max(180),
  // 3. Work details
  leavePlanId: optId,
  timePolicyId: optId,
  biometricId: txt(40),
  role: z.enum(["employee", "hr", "admin"]),
  // 4. Compensation
  payrollEnabled: z.boolean(),
  ctc: z.number().min(0).max(1e9).nullable(),
  ctcEffective: optDay,
  payFrequency: z.enum(["monthly"]),
  taxRegime: z.enum(["new", "old"]),
  pfEligible: z.boolean(),
  bonusInCtc: z.boolean(),
});
export type NewEmployee = z.infer<typeof Input>;
type Res = { ok?: string; error?: string; id?: number; field?: string };

export async function addEmployee(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  if (await isPreviewing(v)) return { error: "You are previewing someone else. Switch back to yourself to add employees." };
  const p = Input.safeParse(input);
  if (!p.success) {
    const i = p.error.issues[0];
    return { error: i.message, field: String(i.path[0] ?? "") };
  }
  const a = p.data;
  const today = todayIST();
  if (a.dateOfBirth >= today) return { error: "Date of birth must be in the past", field: "dateOfBirth" };
  if (a.dateOfBirth > addDays(today, -14 * 365)) return { error: "Check the date of birth: they would be under 14", field: "dateOfBirth" };
  if (a.payrollEnabled && !a.ctc) return { error: "Enter the annual salary or turn payroll off", field: "ctc" };
  const db = await getDb();
  const [codeClash] = await db.select({ id: t.employees.id }).from(t.employees).where(eq(t.employees.code, a.code));
  if (codeClash) return { error: `Employee number ${a.code} is already taken`, field: "code" };
  if (a.email) {
    const [clash] = await db.select({ id: t.employees.id }).from(t.employees).where(sql`lower(${t.employees.email}) = ${a.email}`);
    if (clash) return { error: "Another employee already uses this work email", field: "email" };
  }
  if (a.biometricId) {
    const [clash] = await db.select({ id: t.employees.id }).from(t.employees).where(eq(t.employees.biometricId, a.biometricId));
    if (clash) return { error: "Another employee already has this attendance number", field: "biometricId" };
  }
  if (a.dottedManagerId && a.dottedManagerId === a.managerId) return { error: "The dotted-line manager can't be the reporting manager", field: "dottedManagerId" };

  // Not joined yet → Onboarding; joined → Probation if a probation period is set, else Active.
  const status = a.dateOfJoining > today ? "onboarding" : a.probationDays > 0 ? "probation" : "active";
  const probationEnd = a.probationDays > 0 ? addDays(a.dateOfJoining, a.probationDays) : null;
  const [row] = await db.insert(t.employees).values({
    code: a.code, firstName: a.firstName, lastName: a.lastName, displayName: a.displayName, email: a.email || null, personalEmail: a.personalEmail || null,
    phone: a.phone || null, gender: a.gender, dateOfBirth: a.dateOfBirth, designation: a.designation, departmentId: a.departmentId, locationId: a.locationId,
    managerId: a.managerId, role: a.role, status, employmentType: a.employmentType, dateOfJoining: a.dateOfJoining,
    leavePlanId: a.leavePlanId, timePolicyId: a.timePolicyId, biometricId: a.biometricId || null,
    meta: {
      source: "manual", workCountry: a.workCountry, middleName: a.middleName, nationality: a.nationality, secondaryTitle: a.secondaryTitle, timeType: a.timeType,
      dottedManagerId: a.dottedManagerId, probationDays: a.probationDays, probationEnd, noticeDays: a.noticeDays,
      compensation: a.payrollEnabled ? { ctc: a.ctc, effectiveFrom: a.ctcEffective || a.dateOfJoining, payFrequency: a.payFrequency, taxRegime: a.taxRegime, pfEligible: a.pfEligible, bonusInCtc: a.bonusInCtc } : null,
    },
  }).returning();
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "employee", row.id, `Added ${row.displayName} (${row.code}), joining ${fD(a.dateOfJoining)}`);
  if (!row.email) {
    await db.insert(t.inboxItems).values({
      kind: "people.missing_email", title: `Add sign-in email for ${row.displayName}`,
      body: "They can't sign in until their work email is on their profile and HR sets a password.",
      assigneeRole: "admin", subjectId: row.id, link: `/people/${row.id}?edit=1`, dedupeKey: `missing_email:${row.id}`,
    }).onConflictDoNothing();
  }
  // New joiners (joining today or later) get the onboarding checklist.
  const n = a.dateOfJoining >= today ? await startOnboarding(row.id, { id: v.id, name: v.name }) : 0;
  revalidatePath("/", "layout");
  return { ok: `${row.displayName} added as ${row.code}.${n ? ` ${n} onboarding tasks assigned.` : ""}`, id: row.id };
}
