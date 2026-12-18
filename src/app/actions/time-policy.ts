"use server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { policyConfig } from "@/lib/policy-config";

type Res = { ok?: string; error?: string; id?: number };
const done = (ok: string, id?: number): Res => { revalidatePath("/", "layout"); return { ok, id }; };

const Save = z.object({
  id: z.number().int().positive().nullable(),
  name: z.string().trim().min(2, "Give the policy a name").max(80),
  description: z.string().trim().max(300),
  config: policyConfig,
});

/** Create (id null) or update a time tracking policy. */
export async function savePolicy(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Save.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the policy settings." };
  const { id, name, description, config } = p.data;
  const geo = config.remote.geo;
  if (config.remote.allowed && geo.on && geo.lat === 0 && geo.lng === 0) return { error: "Set the office location for the location restriction." };
  for (const [r, what] of [[config.wfh, "Work from home"], [config.od, "On duty"]] as const) {
    if (r.allowed && r.weekdays.on && !r.weekdays.days.length) return { error: `${what}: pick at least one weekday.` };
  }
  const db = await getDb();
  const [same] = await db.select({ id: t.timePolicies.id }).from(t.timePolicies).where(and(sql`lower(${t.timePolicies.name}) = ${name.toLowerCase()}`, ne(t.timePolicies.id, id ?? 0)));
  if (same) return { error: "Another policy already has this name." };
  if (id) {
    const [before] = await db.select().from(t.timePolicies).where(eq(t.timePolicies.id, id));
    if (!before) return { error: "This policy no longer exists." };
    await db.update(t.timePolicies).set({ name, description: description || null, config, updatedAt: new Date() }).where(eq(t.timePolicies.id, id));
    await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "time_policy", id, `Updated time tracking policy ${name}`, { config: { from: before.config, to: config } });
    return done("Policy saved.", id);
  }
  const [row] = await db.insert(t.timePolicies).values({ name, description: description || null, config }).returning();
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "time_policy", row.id, `Added time tracking policy ${name}`);
  return done(`Added ${name}. Allocate employees to put it to use.`, row.id);
}

export async function deletePolicy(id: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [p] = await db.select().from(t.timePolicies).where(eq(t.timePolicies.id, Number(id)));
  if (!p) return { error: "This policy no longer exists." };
  if (p.isDefault) return { error: "The default policy can't be deleted. Make another policy the default first." };
  const used = await db.select({ id: t.employees.id }).from(t.employees).where(and(eq(t.employees.timePolicyId, p.id), ne(t.employees.status, "exited")));
  if (used.length) return { error: `${used.length} employee${used.length === 1 ? " is" : "s are"} on this policy. Move them first.` };
  await db.update(t.employees).set({ timePolicyId: null }).where(eq(t.employees.timePolicyId, p.id)); // people who have left
  await db.delete(t.timePolicies).where(eq(t.timePolicies.id, p.id));
  await audit({ actorId: v.id, actorLabel: v.name }, "DELETE", "time_policy", p.id, `Deleted time tracking policy ${p.name}`);
  return done(`Deleted ${p.name}.`);
}

export async function makeDefaultPolicy(id: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [p] = await db.select().from(t.timePolicies).where(eq(t.timePolicies.id, Number(id)));
  if (!p) return { error: "This policy no longer exists." };
  await db.update(t.timePolicies).set({ isDefault: sql`case when ${t.timePolicies.id} = ${p.id} then 1 else 0 end` });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "time_policy", p.id, `Made ${p.name} the default time tracking policy`);
  return done(`${p.name} is now the default.`);
}

export async function allocatePolicy(employeeIds: number[], policyId: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const q = z.object({ ids: z.array(z.number().int().positive()).min(1, "Pick at least one employee").max(1000), pid: z.number().int().positive() }).safeParse({ ids: employeeIds, pid: policyId });
  if (!q.success) return { error: q.error.issues[0]?.message };
  const db = await getDb();
  const [p] = await db.select().from(t.timePolicies).where(eq(t.timePolicies.id, q.data.pid));
  if (!p) return { error: "This policy no longer exists." };
  const rows = await db.update(t.employees).set({ timePolicyId: p.id }).where(inArray(t.employees.id, q.data.ids)).returning({ id: t.employees.id, name: t.employees.displayName });
  for (const e of rows) await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "employee", e.id, `Time tracking policy for ${e.name} set to ${p.name}`);
  return done(`${p.name} applied to ${rows.length} employee${rows.length === 1 ? "" : "s"}.`);
}
