"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requireViewer, requirePeopleAdmin } from "@/lib/auth/current";
import { audit, diff } from "@/lib/audit";
import { autoClose } from "@/lib/inbox";
import { allowedDomains } from "@/lib/auth/google";

export type FormState = { ok?: string; error?: string; fieldErrors?: Record<string, string[] | undefined>; values?: Record<string, string> } | undefined;

const opt = z.string().trim().max(200).transform((s) => s || null);
const optDate = z.string().trim().transform((s) => s || null).refine((s) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s), "Use a valid date");
const optId = z.string().trim().transform((s) => (s ? Number(s) : null));
const phone = z.string().trim().max(20).transform((s) => s || null).refine((s) => !s || /^[+\d][\d\s-]{6,}$/.test(s), "Enter a valid phone number");
const personalEmail = z.string().trim().max(200).transform((s) => s || null).refine((s) => !s || z.email().safeParse(s).success, "Enter a valid email");
const workEmail = z.string().trim().toLowerCase().max(200).transform((s) => s || null)
  .refine((s) => !s || z.email().safeParse(s).success, "Enter a valid email")
  .refine((s) => !s || allowedDomains().includes(s.split("@")[1]), `Must be a work email (${allowedDomains().join(", ")})`);

const SelfFields = z.object({ phone, personalEmail });
const AdminFields = z.object({
  firstName: z.string().trim().min(1, "Required").max(80),
  lastName: z.string().trim().max(80),
  email: workEmail,
  phone, personalEmail,
  designation: opt,
  departmentId: optId,
  locationId: optId,
  managerId: optId,
  role: z.enum(["employee", "hr", "admin"]),
  status: z.enum(["onboarding", "probation", "active", "notice", "exited"]),
  employmentType: z.enum(["full_time", "intern", "contract", "consultant"]),
  dateOfJoining: optDate,
  dateOfBirth: optDate,
  exitDate: optDate,
  gender: opt,
});

function form(fd: FormData) {
  return Object.fromEntries([...fd.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));
}

export async function updatePerson(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requireViewer();
  const id = Number(fd.get("id"));
  const db = await getDb();
  const [before] = await db.select().from(t.employees).where(eq(t.employees.id, id));
  if (!before) return { error: "Employee not found." };

  const isSelf = v.id === id;
  if (!v.isPeopleAdmin && !isSelf) return { error: "You can only edit your own profile." };

  const values = form(fd);
  const schema = v.isPeopleAdmin ? AdminFields : SelfFields;
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { values, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>, error: "Please fix the highlighted fields." };
  const data = parsed.data as Partial<t.Employee>;

  if (v.isPeopleAdmin) {
    const a = parsed.data as z.infer<typeof AdminFields>;
    if (a.managerId === id) return { values, fieldErrors: { managerId: ["Someone can't report to themselves"] } };
    if (a.managerId && (await reportsTo(a.managerId, id))) return { values, fieldErrors: { managerId: ["That would create a reporting loop"] } };
    if (isSelf && a.role !== "admin" && before.role === "admin") return { values, fieldErrors: { role: ["You can't remove your own admin access"] } };
    if (a.email) {
      const [clash] = await db.select({ id: t.employees.id }).from(t.employees).where(sql`lower(${t.employees.email}) = ${a.email} and ${t.employees.id} <> ${id}`);
      if (clash) return { values, fieldErrors: { email: ["Another employee already uses this email"] } };
    }
    data.displayName = `${a.firstName} ${a.lastName}`.trim();
  }

  const changes = diff(before as unknown as Record<string, unknown>, data as Record<string, unknown>);
  if (!Object.keys(changes).length) return { values, ok: "No changes to save." };
  await db.update(t.employees).set({ ...data, updatedAt: new Date() }).where(eq(t.employees.id, id));
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "employee", id, `Updated ${before.displayName}: ${Object.keys(changes).join(", ")}`, changes);
  if (data.email) await autoClose(`missing_email:${id}`, v.id, "Email added");

  revalidatePath("/", "layout");
  return { values, ok: "Saved." };
}

/** True if `managerId` is (directly or indirectly) managed by `employeeId`. */
async function reportsTo(managerId: number, employeeId: number) {
  const db = await getDb();
  let cur: number | null = managerId;
  for (let i = 0; cur && i < 50; i++) {
    if (cur === employeeId) return true;
    const [r]: { m: number | null }[] = await db.select({ m: t.employees.managerId }).from(t.employees).where(eq(t.employees.id, cur));
    cur = r?.m ?? null;
  }
  return false;
}

export async function createPerson(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requirePeopleAdmin();
  const values = form(fd);
  const parsed = AdminFields.safeParse(values);
  if (!parsed.success) return { values, fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>, error: "Please fix the highlighted fields." };
  const a = parsed.data;
  const db = await getDb();
  if (a.email) {
    const [clash] = await db.select({ id: t.employees.id }).from(t.employees).where(sql`lower(${t.employees.email}) = ${a.email}`);
    if (clash) return { values, fieldErrors: { email: ["Another employee already uses this email"] } };
  }
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(t.employees);
  const [row] = await db.insert(t.employees).values({
    ...a, code: `ZOI-${String(Number(n) + 1).padStart(4, "0")}`, displayName: `${a.firstName} ${a.lastName}`.trim(), meta: { source: "manual" },
  }).returning();
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "employee", row.id, `Added ${row.displayName} (${row.code})`);
  if (!row.email) {
    await db.insert(t.inboxItems).values({
      kind: "people.missing_email", title: `Add work email for ${row.displayName}`,
      body: "They can't sign in with Google until their work email is on their profile.",
      assigneeRole: "admin", subjectId: row.id, link: `/people/${row.id}?edit=1`, dedupeKey: `missing_email:${row.id}`,
    }).onConflictDoNothing();
  }
  revalidatePath("/", "layout");
  redirect(`/people/${row.id}`);
}

const NamedThing = z.object({ name: z.string().trim().min(2, "At least 2 characters").max(80) });

export async function addDepartment(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requirePeopleAdmin();
  const p = NamedThing.safeParse({ name: fd.get("name") });
  if (!p.success) return { fieldErrors: z.flattenError(p.error).fieldErrors as Record<string, string[]> };
  const db = await getDb();
  const [dupe] = await db.select({ id: t.departments.id }).from(t.departments).where(sql`lower(${t.departments.name}) = lower(${p.data.name})`);
  if (dupe) return { error: "That department already exists." };
  const [row] = await db.insert(t.departments).values({ name: p.data.name }).returning();
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "department", row.id, `Added department ${row.name}`);
  revalidatePath("/admin");
  return { ok: `Added ${row.name}.` };
}

export async function addLocation(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requirePeopleAdmin();
  const p = NamedThing.safeParse({ name: fd.get("name") });
  if (!p.success) return { fieldErrors: z.flattenError(p.error).fieldErrors as Record<string, string[]> };
  const db = await getDb();
  const [row] = await db.insert(t.locations).values({ name: p.data.name, city: p.data.name }).onConflictDoNothing().returning();
  if (!row) return { error: "That location already exists." };
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "location", row.id, `Added location ${row.name}`);
  revalidatePath("/admin");
  return { ok: `Added ${row.name}.` };
}
