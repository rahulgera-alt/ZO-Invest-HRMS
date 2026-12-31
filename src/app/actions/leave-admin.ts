"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { getCoreState, getTimeLeaveState } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { typesFor } from "@/lib/leave";
import { accrualsFor, hasYearEnd } from "@/lib/leave-plan-rules";
import { planMembers, yearEnd } from "@/lib/leave-year-end";
import { getSettings } from "@/lib/settings";
import { addDays, todayIST } from "@/lib/dates";

type Res = { ok?: string; error?: string; id?: string };
const done = (ok: string, id?: string): Res => { revalidatePath("/", "layout"); return { ok, id }; };
const bad = (e: z.ZodError): Res => ({ error: e.issues[0]?.message ?? "Check the form." });
const Id = z.string().min(1);

function serializePlanTypes(pts: Array<{ leaveTypeId: string; configured: number; accrual: string; quota: string; deductsAbsence: number; sandwich: number; allowHalfDay: number; allowNegative: number; requiresApproval: number; yearEnd: string; yearEndCap: string | null }>) {
  return pts.map((pt) => ({
    leaveTypeId: pt.leaveTypeId,
    configured: Boolean(pt.configured),
    accrual: pt.accrual,
    quota: Number(pt.quota),
    deductsAbsence: Boolean(pt.deductsAbsence),
    sandwich: Boolean(pt.sandwich),
    allowHalfDay: Boolean(pt.allowHalfDay),
    allowNegative: Boolean(pt.allowNegative),
    requiresApproval: Boolean(pt.requiresApproval),
    yearEnd: pt.yearEnd,
    yearEndCap: pt.yearEndCap != null ? Number(pt.yearEndCap) : null,
  }));
}

/* ───────── Leave plans ───────── */

const Plan = z.object({ id: Id.nullable(), name: z.string().trim().min(2, "Give the plan a name").max(80), description: z.string().trim().max(300) });

export async function saveLeavePlan(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Plan.safeParse(input);
  if (!p.success) return bad(p.error);
  const { id, name, description } = p.data;
  const { leavePlans, leavePlanTypes } = await getTimeLeaveState();
  const same = leavePlans.find((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== (id ?? ""));
  if (same) return { error: "Another leave plan already has this name." };
  if (id) {
    const existing = leavePlans.find((x) => x.id === id);
    if (!existing) return { error: "This plan no longer exists." };
    await backendJson("PUT", "/api/hrms/leave/plans", {
      externalId: id, name, description: description || undefined, isDefault: Boolean(existing.isDefault),
      types: serializePlanTypes(leavePlanTypes.filter((pt) => pt.planId === id)),
    });
    await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_plan", id, `Updated leave plan ${name}`);
    return done("Leave plan saved.", id);
  }
  const row = await backendJson<{ externalId: string }>("PUT", "/api/hrms/leave/plans", { name, description: description || undefined, isDefault: false, types: [] });
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "leave_plan", row.externalId, `Added leave plan ${name}`);
  return done(`Added ${name}. Now add its leave types.`, row.externalId);
}

export async function deleteLeavePlan(id: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const [{ leavePlans }, { employees }] = await Promise.all([getTimeLeaveState(), getCoreState()]);
  const p = leavePlans.find((x) => x.id === id);
  if (!p) return { error: "This plan no longer exists." };
  if (p.isDefault) return { error: "The default plan can't be deleted. Make another plan the default first." };
  const used = employees.some((e) => e.leavePlanId === p.id && e.status !== "exited");
  if (used) return { error: "Employees are still on this plan. Move them first." };
  await backendJson("DELETE", `/api/hrms/leave/plans/${encodeURIComponent(p.id)}`);
  await audit({ actorId: v.id, actorLabel: v.name }, "DELETE", "leave_plan", p.id, `Deleted leave plan ${p.name}`);
  return done(`Deleted ${p.name}.`);
}

export async function makeDefaultLeavePlan(id: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const { leavePlans, leavePlanTypes } = await getTimeLeaveState();
  const p = leavePlans.find((x) => x.id === id);
  if (!p) return { error: "This plan no longer exists." };
  await backendJson("PUT", "/api/hrms/leave/plans", {
    externalId: p.id, name: p.name, description: p.description ?? undefined, isDefault: true,
    types: serializePlanTypes(leavePlanTypes.filter((pt) => pt.planId === p.id)),
  });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_plan", p.id, `Made ${p.name} the default leave plan`);
  return done(`${p.name} is now the default.`);
}

export async function assignLeavePlan(employeeIds: string[], planId: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const q = z.object({ ids: z.array(Id).min(1, "Pick at least one employee").max(1000), pid: Id }).safeParse({ ids: employeeIds, pid: planId });
  if (!q.success) return bad(q.error);
  const [{ leavePlans, leavePlanTypes }, { employees }] = await Promise.all([getTimeLeaveState(), getCoreState()]);
  const p = leavePlans.find((x) => x.id === q.data.pid);
  if (!p) return { error: "This plan no longer exists." };
  const ready = leavePlanTypes.some((pt) => pt.planId === p.id && pt.configured);
  if (!ready) return { error: "Set up at least one leave type in this plan before assigning people." };
  await backendJson("POST", "/api/hrms/leave/plans/assign", { employeeIds: q.data.ids, planId: p.id });
  const rows = employees.filter((e) => q.data.ids.includes(e.id));
  for (const e of rows) await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "employee", e.id, `Leave plan for ${e.displayName} set to ${p.name}`);
  return done(`${p.name} applied to ${rows.length} employee${rows.length === 1 ? "" : "s"}.`);
}

/* ───────── Leave types inside a plan ───────── */

export async function addPlanType(planId: string, leaveTypeId: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const { leavePlans, leavePlanTypes, leaveTypes } = await getTimeLeaveState();
  const plan = leavePlans.find((x) => x.id === planId);
  const type = leaveTypes.find((x) => x.id === leaveTypeId && x.active);
  if (!plan || !type) return { error: "Plan or leave type not found." };
  const mine = leavePlanTypes.filter((pt) => pt.planId === plan.id);
  if (mine.some((pt) => pt.leaveTypeId === type.id)) return { error: `${type.name} is already in this plan.` };
  if (type.kind === "comp_off") {
    const ltMap = new Map(leaveTypes.map((x) => [x.id, x]));
    if (mine.some((pt) => ltMap.get(pt.leaveTypeId)?.kind === "comp_off")) {
      return { error: "This plan already has a comp off leave type." };
    }
  }
  const nextTypes = [
    ...serializePlanTypes(mine),
    {
      leaveTypeId: type.id,
      configured: false,
      accrual: accrualsFor(type.kind)[type.kind === "incident" ? 1 : 0],
      quota: 0,
      deductsAbsence: false,
      sandwich: true,
      allowHalfDay: true,
      allowNegative: false,
      requiresApproval: true,
      yearEnd: "reset",
      yearEndCap: null,
    },
  ];
  await backendJson("PUT", "/api/hrms/leave/plans", { externalId: plan.id, name: plan.name, description: plan.description ?? undefined, isDefault: Boolean(plan.isDefault), types: nextTypes });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_plan", plan.id, `Added ${type.name} to ${plan.name}`);
  return done(`Added ${type.name}. Set up its quota so employees can use it.`);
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
  const { leavePlans, leavePlanTypes, leaveTypes } = await getTimeLeaveState();
  const pt = leavePlanTypes.find((x) => x.id === a.id);
  const type = pt ? leaveTypes.find((x) => x.id === pt.leaveTypeId) : undefined;
  const plan = pt ? leavePlans.find((x) => x.id === pt.planId) : undefined;
  if (!pt || !type || !plan) return { error: "This leave type is no longer in the plan." };
  if (!accrualsFor(type.kind).includes(a.accrual)) return { error: "That quota option doesn't fit this leave category." };
  const counted = hasYearEnd(a.accrual);
  if (counted && !(a.quota > 0)) return { error: "Enter the number of days." };
  if (a.accrual === "monthly_upfront" && a.quota > 31) return { error: "A monthly credit can't be more than 31 days." };

  const b = (x: boolean) => (x ? 1 : 0);
  const set = {
    configured: 1, accrual: a.accrual, quota: counted ? String(a.quota) : "0", deductsAbsence: b(a.deductsAbsence), sandwich: b(a.sandwich), allowHalfDay: b(a.allowHalfDay),
    allowNegative: b(a.allowNegative), requiresApproval: b(a.requiresApproval), yearEnd: counted ? a.yearEnd : "reset" as const, yearEndCap: counted && a.yearEnd !== "reset" && a.yearEndCap != null ? String(a.yearEndCap) : null,
  };
  const nextTypes = serializePlanTypes(
    leavePlanTypes
      .filter((x) => x.planId === plan.id)
      .map((x) => {
        if (x.id === pt.id) return { ...x, ...set };
        return a.deductsAbsence ? { ...x, deductsAbsence: 0 } : x;
      })
  );
  await backendJson("PUT", "/api/hrms/leave/plans", { externalId: plan.id, name: plan.name, description: plan.description ?? undefined, isDefault: Boolean(plan.isDefault), types: nextTypes });
  const old = pt as unknown as Record<string, unknown>;
  const changes = Object.fromEntries(Object.entries(set).filter(([k, val]) => String(old[k]) !== String(val)).map(([k, val]) => [k, { from: old[k], to: val }]));
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_plan", pt.planId, `Set up ${type.name} in ${plan.name}`, changes);
  return done(`${type.name} saved.`);
}

export async function removePlanType(id: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const { leavePlans, leavePlanTypes, leaveTypes, leaveRequests, leaveCredits } = await getTimeLeaveState();
  const pt = leavePlanTypes.find((x) => x.id === id);
  const type = pt ? leaveTypes.find((x) => x.id === pt.leaveTypeId) : undefined;
  const plan = pt ? leavePlans.find((x) => x.id === pt.planId) : undefined;
  if (!pt || !type || !plan) return { error: "This leave type is no longer in the plan." };
  const ids = new Set((await planMembers()).people.filter((e) => e.planId === pt.planId).map((e) => e.id));
  if (ids.size && pt.configured) {
    const lv = leaveRequests.some((r) => ids.has(r.employeeId) && r.leaveTypeId === pt.leaveTypeId && ["recorded", "approved", "pending"].includes(r.status));
    const cr = leaveCredits.some((c) => ids.has(c.employeeId) && c.leaveTypeId === pt.leaveTypeId);
    if (lv || cr) return { error: `People on this plan already have ${type.name} leave or adjustments, so it can't be removed.` };
  }
  const nextTypes = serializePlanTypes(leavePlanTypes.filter((x) => x.planId === plan.id && x.id !== pt.id));
  await backendJson("PUT", "/api/hrms/leave/plans", { externalId: plan.id, name: plan.name, description: plan.description ?? undefined, isDefault: Boolean(plan.isDefault), types: nextTypes });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_plan", pt.planId, `Removed ${type.name} from ${plan.name}`);
  return done(`Removed ${type.name} from the plan.`);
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
  const { leaveTypes, leavePlanTypes } = await getTimeLeaveState();
  const others = leaveTypes.filter((x) => x.id !== (id ?? ""));
  if (others.some((x) => x.code.toUpperCase() === code)) return { error: `The code ${code} is already used.` };
  if (others.some((x) => x.name.toLowerCase() === name.toLowerCase())) return { error: "Another leave type already has this name." };
  const set = { name, identifier: code, kind, policy: policy || null, isActive: active, isPaid: kind !== "unpaid" };
  if (id) {
    const before = leaveTypes.find((x) => x.id === id);
    if (!before) return { error: "Leave type not found." };
    if (before.kind !== kind && leavePlanTypes.some((pt) => pt.leaveTypeId === id)) {
      return { error: "The category can't change while the leave type is in a plan." };
    }
    await backendJson("PUT", "/api/hrms/leave/types", { externalId: id, ...set });
    const old = before as unknown as Record<string, unknown>;
    await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_type", id, `Updated ${name}`,
      Object.fromEntries(Object.entries(set).filter(([k, val]) => String(old[k] ?? "") !== String(val ?? "")).map(([k, val]) => [k, { from: old[k], to: val }])));
    return done(`${name} saved.`, id);
  }
  const top = leaveTypes.reduce((m, x) => Math.max(m, x.sort), 0);
  const row = await backendJson<{ externalId: string }>("PUT", "/api/hrms/leave/types", { ...set, accrual: accrualsFor(kind)[0], sort: top + 1 });
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "leave_type", row.externalId, `Added leave type ${name} (${code})`);
  return done(`Added ${name}. Add it to a leave plan to give employees a quota.`, row.externalId);
}

/* ───────── Initial adjustments (opening balances) ───────── */

export type OpeningRow = { code: string; type: string; days: string; date: string; note: string };
export type OpeningCheck = { name: string; typeName: string; error: string };

export async function importOpening(rows: OpeningRow[], commit: boolean): Promise<{ error?: string; ok?: string; checks?: OpeningCheck[] }> {
  const v = await requirePeopleAdmin();
  const q = z.array(z.object({ code: z.string().max(40), type: z.string().max(20), days: z.string().max(12), date: z.string().max(12), note: z.string().max(300) })).min(1, "No rows found").max(500, "Import at most 500 rows at a time").safeParse(rows);
  if (!q.success) return { error: q.error.issues[0]?.message };
  const today = todayIST();
  const [{ employees: emps }, { leaveTypes: types, leaveCredits }, settings] = await Promise.all([getCoreState(), getTimeLeaveState(), getSettings()]);
  const have = leaveCredits.filter((c) => c.source === "opening");
  const seen = new Set(have.map((c) => `${c.employeeId}:${c.leaveTypeId}`));
  const values: Array<{ employeeId: string; leaveTypeId: string; days: number; effectiveOn: string; expiresOn?: string; reason: string; source: string }> = [];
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
    values.push({ employeeId: e.id, leaveTypeId: mine.id, days, effectiveOn: date, expiresOn: mine.accrual === "credits_only" && days > 0 ? addDays(date, settings.compOffExpiryDays) : undefined, reason: r.note.trim() || "Opening balance", source: "opening" });
  }
  const wrong = checks.filter((c) => c.error).length;
  if (!commit) return { checks };
  if (wrong) return { checks, error: `Fix ${wrong} row${wrong === 1 ? "" : "s"} first. Nothing was imported.` };
  for (const val of values) {
    await backendJson("POST", "/api/hrms/leave/credits", val);
  }
  await audit({ actorId: v.id, actorLabel: v.name }, "LEAVE_ADJUST", "leave_credit", "opening", `Imported ${values.length} opening leave balance(s)`);
  return done(`Imported ${values.length} opening balance${values.length === 1 ? "" : "s"}.`);
}

/* ───────── Year-end processing ───────── */

const Finalize = z.object({ planId: Id, year: z.number().int().min(2000).max(2100), rows: z.array(z.object({ employeeId: Id, leaveTypeId: Id, carried: z.number().min(0).max(1000), encashed: z.number().min(0).max(1000) })).max(5000) });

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
  const { leavePlanTypes } = await getTimeLeaveState();
  const monthly = new Set(leavePlanTypes.filter((x) => x.planId === planId && x.accrual === "monthly_upfront").map((x) => x.leaveTypeId));
  for (const { r, carried, encashed, lapsed } of out) {
    await backendJson("POST", "/api/hrms/leave/year-end/record", { planId, employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, year, closing: r.closing, carried, encashed, lapsed });
    const days = monthly.has(r.leaveTypeId) ? -(encashed + lapsed) : carried;
    if (days) {
      await backendJson("POST", "/api/hrms/leave/credits", {
        employeeId: r.employeeId, leaveTypeId: r.leaveTypeId, days: Math.round(days * 100) / 100, effectiveOn: `${year + 1}-01-01`, source: "year_end",
        reason: `${year} year end: ${carried} carried forward, ${encashed} encashed, ${lapsed} lapsed`,
      });
    }
  }
  await audit({ actorId: v.id, actorLabel: v.name }, "LEAVE_YEAR_END", "leave_plan", planId, `Processed leave year end ${year}: ${out.length} balance(s)`);
  return done(`Year end ${year} processed.`);
}
