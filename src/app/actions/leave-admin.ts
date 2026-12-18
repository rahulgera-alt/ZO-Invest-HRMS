"use server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, max, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { typesFor } from "@/lib/leave";
import { accrualsFor, hasYearEnd } from "@/lib/leave-plan-rules";
import { planMembers, yearEnd } from "@/lib/leave-year-end";
import { getSettings } from "@/lib/settings";
import { addDays, todayIST } from "@/lib/dates";

type Res = { ok?: string; error?: string; id?: number };
const done = (ok: string, id?: number): Res => { revalidatePath("/", "layout"); return { ok, id }; };
const bad = (e: z.ZodError): Res => ({ error: e.issues[0]?.message ?? "Check the form." });
const Id = z.number().int().positive();

/* ───────── Leave plans ───────── */

const Plan = z.object({ id: Id.nullable(), name: z.string().trim().min(2, "Give the plan a name").max(80), description: z.string().trim().max(300) });

export async function saveLeavePlan(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Plan.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, name, description } = p.data;
  const db = await getDb();
  const [same] = await db.select({ id: t.leavePlans.id }).from(t.leavePlans).where(and(sql`lower(${t.leavePlans.name}) = ${name.toLowerCase()}`, ne(t.leavePlans.id, id ?? 0)));
  if (same) return { error: "Another leave plan already has this name." };
  if (id) {
    const [row] = await db.update(t.leavePlans).set({ name, description: description || null }).where(eq(t.leavePlans.id, id)).returning();
    if (!row) return { error: "This plan no longer exists." };
    await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_plan", id, `Updated leave plan ${name}`);
    return done("Leave plan saved.", id);
  }
  const [row] = await db.insert(t.leavePlans).values({ name, description: description || null }).returning();
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "leave_plan", row.id, `Added leave plan ${name}`);
  return done(`Added ${name}. Now add its leave types.`, row.id);
}

export async function deleteLeavePlan(id: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [p] = await db.select().from(t.leavePlans).where(eq(t.leavePlans.id, Number(id)));
  if (!p) return { error: "This plan no longer exists." };
  if (p.isDefault) return { error: "The default plan can't be deleted. Make another plan the default first." };
  const used = await db.select({ id: t.employees.id }).from(t.employees).where(and(eq(t.employees.leavePlanId, p.id), ne(t.employees.status, "exited")));
  if (used.length) return { error: "Employees are still on this plan. Move them first." };
  await db.update(t.employees).set({ leavePlanId: null }).where(eq(t.employees.leavePlanId, p.id)); // people who have left
  await db.delete(t.leavePlans).where(eq(t.leavePlans.id, p.id));
  await audit({ actorId: v.id, actorLabel: v.name }, "DELETE", "leave_plan", p.id, `Deleted leave plan ${p.name}`);
  return done(`Deleted ${p.name}.`);
}

export async function makeDefaultLeavePlan(id: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [p] = await db.select().from(t.leavePlans).where(eq(t.leavePlans.id, Number(id)));
  if (!p) return { error: "This plan no longer exists." };
  await db.update(t.leavePlans).set({ isDefault: sql`case when ${t.leavePlans.id} = ${p.id} then 1 else 0 end` });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_plan", p.id, `Made ${p.name} the default leave plan`);
  return done(`${p.name} is now the default.`);
}

export async function assignLeavePlan(employeeIds: number[], planId: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const q = z.object({ ids: z.array(Id).min(1, "Pick at least one employee").max(1000), pid: Id }).safeParse({ ids: employeeIds, pid: planId });
  if (!q.success) return bad(q.error);
  const db = await getDb();
  const [p] = await db.select().from(t.leavePlans).where(eq(t.leavePlans.id, q.data.pid));
  if (!p) return { error: "This plan no longer exists." };
  const ready = await db.select({ id: t.leavePlanTypes.id }).from(t.leavePlanTypes).where(and(eq(t.leavePlanTypes.planId, p.id), eq(t.leavePlanTypes.configured, 1)));
  if (!ready.length) return { error: "Set up at least one leave type in this plan before assigning people." };
  const rows = await db.update(t.employees).set({ leavePlanId: p.id }).where(inArray(t.employees.id, q.data.ids)).returning({ id: t.employees.id, name: t.employees.displayName });
  for (const e of rows) await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "employee", e.id, `Leave plan for ${e.name} set to ${p.name}`);
  return done(`${p.name} applied to ${rows.length} employee${rows.length === 1 ? "" : "s"}.`);
}

/* ───────── Leave types inside a plan ───────── */

export async function addPlanType(planId: number, leaveTypeId: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [[plan], [type]] = await Promise.all([
    db.select().from(t.leavePlans).where(eq(t.leavePlans.id, Number(planId))),
    db.select().from(t.leaveTypes).where(and(eq(t.leaveTypes.id, Number(leaveTypeId)), eq(t.leaveTypes.active, 1))),
  ]);
  if (!plan || !type) return { error: "Plan or leave type not found." };
  if (type.kind === "comp_off") {
    const [co] = await db.select({ id: t.leavePlanTypes.id }).from(t.leavePlanTypes).innerJoin(t.leaveTypes, eq(t.leavePlanTypes.leaveTypeId, t.leaveTypes.id)).where(and(eq(t.leavePlanTypes.planId, plan.id), eq(t.leaveTypes.kind, "comp_off")));
    if (co) return { error: "This plan already has a comp off leave type." };
  }
  const [row] = await db.insert(t.leavePlanTypes).values({ planId: plan.id, leaveTypeId: type.id, accrual: accrualsFor(type.kind)[type.kind === "incident" ? 1 : 0] }).onConflictDoNothing().returning();
  if (!row) return { error: `${type.name} is already in this plan.` };
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_plan", plan.id, `Added ${type.name} to ${plan.name}`);
  return done(`Added ${type.name}. Set up its quota so employees can use it.`, row.id);
}

const Setup = z.object({
  id: Id,
  accrual: z.enum(["monthly_upfront", "annual_fixed", "credits_only", "unlimited"]),
  quota: z.number().min(0).max(366),
  deductsAbsence: z.boolean(), sandwich: z.boolean(), allowHalfDay: z.boolean(), allowNegative: z.boolean(), requiresApproval: z.boolean(),
  yearEnd: z.enum(["reset", "carry", "encash"]),
  yearEndCap: z.number().min(0).max(366).nullable(),
});

export async function setupPlanType(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Setup.safeParse(input);
  if (!p.success) return bad(p.error);
  const a = p.data;
  const db = await getDb();
  const [row] = await db.select({ pt: t.leavePlanTypes, type: t.leaveTypes, plan: t.leavePlans.name }).from(t.leavePlanTypes)
    .innerJoin(t.leaveTypes, eq(t.leavePlanTypes.leaveTypeId, t.leaveTypes.id)).innerJoin(t.leavePlans, eq(t.leavePlanTypes.planId, t.leavePlans.id)).where(eq(t.leavePlanTypes.id, a.id));
  if (!row) return { error: "This leave type is no longer in the plan." };
  if (!accrualsFor(row.type.kind).includes(a.accrual)) return { error: "That quota option doesn't fit this leave category." };
  const counted = hasYearEnd(a.accrual);
  if (counted && !(a.quota > 0)) return { error: "Enter the number of days." };
  if (a.accrual === "monthly_upfront" && a.quota > 31) return { error: "A monthly credit can't be more than 31 days." };
  const b = (x: boolean) => (x ? 1 : 0);
  const set = {
    configured: 1, accrual: a.accrual, quota: counted ? String(a.quota) : "0", deductsAbsence: b(a.deductsAbsence), sandwich: b(a.sandwich), allowHalfDay: b(a.allowHalfDay),
    allowNegative: b(a.allowNegative), requiresApproval: b(a.requiresApproval), yearEnd: counted ? a.yearEnd : "reset" as const, yearEndCap: counted && a.yearEnd !== "reset" && a.yearEndCap != null ? String(a.yearEndCap) : null,
  };
  await db.transaction(async (tx) => {
    // Absent days come off one leave type only.
    if (a.deductsAbsence) await tx.update(t.leavePlanTypes).set({ deductsAbsence: 0 }).where(and(eq(t.leavePlanTypes.planId, row.pt.planId), ne(t.leavePlanTypes.id, a.id)));
    await tx.update(t.leavePlanTypes).set(set).where(eq(t.leavePlanTypes.id, a.id));
  });
  const old = row.pt as Record<string, unknown>;
  const changes = Object.fromEntries(Object.entries(set).filter(([k, val]) => String(old[k]) !== String(val)).map(([k, val]) => [k, { from: old[k], to: val }]));
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_plan", row.pt.planId, `Set up ${row.type.name} in ${row.plan}`, changes);
  return done(`${row.type.name} saved.`);
}

export async function removePlanType(id: number): Promise<Res> {
  const v = await requirePeopleAdmin();
  const db = await getDb();
  const [row] = await db.select({ pt: t.leavePlanTypes, type: t.leaveTypes.name, plan: t.leavePlans.name }).from(t.leavePlanTypes)
    .innerJoin(t.leaveTypes, eq(t.leavePlanTypes.leaveTypeId, t.leaveTypes.id)).innerJoin(t.leavePlans, eq(t.leavePlanTypes.planId, t.leavePlans.id)).where(eq(t.leavePlanTypes.id, Number(id)));
  if (!row) return { error: "This leave type is no longer in the plan." };
  const ids = (await planMembers()).people.filter((e) => e.planId === row.pt.planId).map((e) => e.id);
  if (ids.length && row.pt.configured) {
    const [[lv], [cr]] = await Promise.all([
      db.select({ id: t.leaveRequests.id }).from(t.leaveRequests).where(and(inArray(t.leaveRequests.employeeId, ids), eq(t.leaveRequests.leaveTypeId, row.pt.leaveTypeId), inArray(t.leaveRequests.status, ["recorded", "approved", "pending"]))).limit(1),
      db.select({ id: t.leaveCredits.id }).from(t.leaveCredits).where(and(inArray(t.leaveCredits.employeeId, ids), eq(t.leaveCredits.leaveTypeId, row.pt.leaveTypeId))).limit(1),
    ]);
    if (lv || cr) return { error: `People on this plan already have ${row.type} leave or adjustments, so it can't be removed.` };
  }
  await db.delete(t.leavePlanTypes).where(eq(t.leavePlanTypes.id, row.pt.id));
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_plan", row.pt.planId, `Removed ${row.type} from ${row.plan}`);
  return done(`Removed ${row.type} from the plan.`);
}

/* ───────── Leave types ───────── */

const Type = z.object({
  id: Id.nullable(),
  name: z.string().trim().min(2, "Enter a name").max(60),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,6}$/, "Short code: 1 to 6 letters or numbers"),
  kind: z.enum(["regular", "unpaid", "comp_off", "incident"]),
  policy: z.string().trim().max(5000),
  active: z.boolean(),
});

export async function saveLeaveType(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Type.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, name, code, kind, policy, active } = p.data;
  const db = await getDb();
  const others = await db.select().from(t.leaveTypes).where(ne(t.leaveTypes.id, id ?? 0));
  if (others.some((x) => x.code.toUpperCase() === code)) return { error: `The code ${code} is already used.` };
  if (others.some((x) => x.name.toLowerCase() === name.toLowerCase())) return { error: "Another leave type already has this name." };
  const set = { name, code, kind, policy: policy || null, active: active ? 1 : 0, paid: kind === "unpaid" ? 0 : 1 };
  if (id) {
    const [before] = await db.select().from(t.leaveTypes).where(eq(t.leaveTypes.id, id));
    if (!before) return { error: "Leave type not found." };
    if (before.kind !== kind) {
      const [used] = await db.select({ id: t.leavePlanTypes.id }).from(t.leavePlanTypes).where(eq(t.leavePlanTypes.leaveTypeId, id)).limit(1);
      if (used) return { error: "The category can't change while the leave type is in a plan." };
    }
    await db.update(t.leaveTypes).set(set).where(eq(t.leaveTypes.id, id));
    const old = before as Record<string, unknown>;
    await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_type", id, `Updated ${name}`,
      Object.fromEntries(Object.entries(set).filter(([k, val]) => String(old[k] ?? "") !== String(val ?? "")).map(([k, val]) => [k, { from: old[k], to: val }])));
    return done(`${name} saved.`, id);
  }
  const [{ top }] = await db.select({ top: max(t.leaveTypes.sort) }).from(t.leaveTypes);
  const [row] = await db.insert(t.leaveTypes).values({ ...set, accrual: accrualsFor(kind)[0], sort: (top ?? 0) + 1 }).returning();
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "leave_type", row.id, `Added leave type ${name} (${code})`);
  return done(`Added ${name}. Add it to a leave plan to give employees a quota.`, row.id);
}

/* ───────── Initial adjustments (opening balances) ───────── */

export type OpeningRow = { code: string; type: string; days: string; date: string; note: string };
export type OpeningCheck = { name: string; typeName: string; error: string };

/** Checks every row first; with commit it saves them, all or nothing. */
export async function importOpening(rows: OpeningRow[], commit: boolean): Promise<{ error?: string; ok?: string; checks?: OpeningCheck[] }> {
  const v = await requirePeopleAdmin();
  const q = z.array(z.object({ code: z.string().max(40), type: z.string().max(20), days: z.string().max(12), date: z.string().max(12), note: z.string().max(300) })).min(1, "No rows found").max(500, "Import at most 500 rows at a time").safeParse(rows);
  if (!q.success) return { error: q.error.issues[0]?.message };
  const db = await getDb();
  const today = todayIST();
  const [emps, types, have, settings] = await Promise.all([db.select().from(t.employees), db.select().from(t.leaveTypes), db.select().from(t.leaveCredits).where(eq(t.leaveCredits.source, "opening")), getSettings()]);
  const seen = new Set(have.map((c) => `${c.employeeId}:${c.leaveTypeId}`));
  const values: (typeof t.leaveCredits.$inferInsert)[] = [];
  const checks: OpeningCheck[] = [];
  for (const r of q.data) {
    const e = emps.find((x) => x.code.toLowerCase() === r.code.trim().toLowerCase() && x.status !== "exited");
    const ty = types.find((x) => x.code.toLowerCase() === r.type.trim().toLowerCase());
    const mine = e && ty ? (await typesFor(e.id)).find((x) => x.id === ty.id) : undefined;
    const days = Number(r.days), date = r.date.trim() || today, k = `${e?.id}:${ty?.id}`;
    const error = !e ? "No active employee with this number" : !ty ? "No leave type with this code" : !mine ? "Not in this employee's leave plan" : mine.accrual === "unlimited" ? "This leave is unlimited"
      : !r.days.trim() || !Number.isFinite(days) || days === 0 || Math.abs(days) > 366 ? "Days must be a number, not zero"
      : !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) ? "Date must be YYYY-MM-DD" : date > today ? "Date can't be in the future"
      : mine.accrual === "annual_fixed" && date.slice(0, 4) !== today.slice(0, 4) ? "Yearly quotas restart each year, so use a date in this year"
      : mine.accrual === "credits_only" && days > 0 && addDays(date, settings.compOffExpiryDays) < today ? "This comp off would already have expired"
      : seen.has(k) ? "Already has an opening balance. Use Leave Balances to adjust it" : "";
    checks.push({ name: e?.displayName ?? r.code, typeName: ty?.name ?? r.type, error });
    if (error || !e || !mine) continue;
    seen.add(k);
    values.push({ employeeId: e.id, leaveTypeId: mine.id, days: String(days), effectiveOn: date, expiresOn: mine.accrual === "credits_only" && days > 0 ? addDays(date, settings.compOffExpiryDays) : null, reason: r.note.trim() || "Opening balance", source: "opening", createdById: v.id });
  }
  const wrong = checks.filter((c) => c.error).length;
  if (!commit) return { checks };
  if (wrong) return { checks, error: `Fix ${wrong} row${wrong === 1 ? "" : "s"} first. Nothing was imported.` };
  await db.insert(t.leaveCredits).values(values);
  await audit({ actorId: v.id, actorLabel: v.name }, "LEAVE_ADJUST", "leave_credit", "opening", `Imported ${values.length} opening leave balance(s)`);
  return done(`Imported ${values.length} opening balance${values.length === 1 ? "" : "s"}.`);
}

/* ───────── Year-end processing ───────── */

const Finalize = z.object({ planId: Id, year: z.number().int().min(2000).max(2100), rows: z.array(z.object({ employeeId: Id, leaveTypeId: Id, carried: z.number().min(0).max(1000), encashed: z.number().min(0).max(1000) })).max(5000) });

/** Saves the year-end result for a plan and adjusts the new year's balances. Closing balances are recomputed here, never taken from the browser. */
export async function finalizeYearEnd(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Finalize.safeParse(input);
  if (!p.success) return bad(p.error);
  const { planId, year, rows } = p.data;
  if (year !== Number(todayIST().slice(0, 4)) - 1) return { error: "Only last year can be processed, and only once it has ended." };
  const ye = await yearEnd(planId, year);
  if (ye.waiting) return { error: `${ye.waiting} leave request${ye.waiting === 1 ? " is" : "s are"} still pending for ${year}. Approve or reject them first.` };
  const todo = ye.rows.filter((r) => !r.done);
  if (!todo.length) return { error: `${year} is already processed for this plan.` };
  const out: { r: (typeof todo)[number]; carried: number; encashed: number; lapsed: number }[] = [];
  for (const r of todo) {
    const x = rows.find((y) => y.employeeId === r.employeeId && y.leaveTypeId === r.leaveTypeId);
    if (!x) return { error: "The list changed while you were reviewing it. Reload the page and check again." };
    const bal = Math.max(0, r.closing), lapsed = Math.round((bal - x.carried - x.encashed) * 100) / 100;
    if (lapsed < 0) return { error: `${r.name}, ${r.type}: carry forward and encashment can't add up to more than ${bal}.` };
    out.push({ r, carried: x.carried, encashed: x.encashed, lapsed });
  }
  const db = await getDb();
  const monthly = new Set((await db.select().from(t.leavePlanTypes).where(eq(t.leavePlanTypes.planId, planId))).filter((x) => x.accrual === "monthly_upfront").map((x) => x.leaveTypeId));
  try {
    await db.transaction(async (tx) => {
      for (const { r, carried, encashed, lapsed } of out) {
        await tx.insert(t.leaveYearEnd).values({ planId, employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, year, closing: String(r.closing), carried: String(carried), encashed: String(encashed), lapsed: String(lapsed), processedById: v.id });
        // Monthly credits keep adding up, so what isn't carried is taken off. Yearly quotas restart on their own, so what is carried is added.
        const days = monthly.has(r.leaveTypeId) ? -(encashed + lapsed) : carried;
        if (days) await tx.insert(t.leaveCredits).values({
          employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, days: String(Math.round(days * 100) / 100), effectiveOn: `${year + 1}-01-01`, source: "year_end", createdById: v.id,
          reason: `${year} year end: ${carried} carried forward, ${encashed} encashed, ${lapsed} lapsed`,
        });
      }
    });
  } catch {
    return { error: "Nothing was saved. Someone may have processed this year at the same time; reload and check." };
  }
  await audit({ actorId: v.id, actorLabel: v.name }, "LEAVE_YEAR_END", "leave_plan", planId, `Processed leave year end ${year}: ${out.length} balance(s)`);
  return done(`Year end ${year} processed.`);
}
