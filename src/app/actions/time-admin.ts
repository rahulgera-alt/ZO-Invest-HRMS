"use server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/settings";
import { normTime, todayIST } from "@/lib/dates";

export type AdminState = { ok?: string; error?: string } | undefined;
const done = (ok: string) => { revalidatePath("/", "layout"); return { ok }; };

const SettingsForm = z.object({
  shiftStart: z.string(), shiftEnd: z.string(),
  graceMinutes: z.coerce.number().int().min(0).max(120),
  breakMinutes: z.coerce.number().int().min(0).max(240),
  compOffExpiryDays: z.coerce.number().int().min(7).max(365),
});

export async function saveAttendanceSettings(_: AdminState, fd: FormData): Promise<AdminState> {
  const v = await requirePeopleAdmin();
  const p = SettingsForm.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const shiftStart = normTime(p.data.shiftStart), shiftEnd = normTime(p.data.shiftEnd);
  if (!shiftStart || !shiftEnd || shiftEnd <= shiftStart) return { error: "Shift end must be after shift start." };
  const weeklyOffs = fd.getAll("weeklyOffs").map(Number).filter((n) => n >= 0 && n <= 6);
  const before = await getSettings();
  const value = { ...before, shiftStart, shiftEnd, graceMinutes: p.data.graceMinutes, breakMinutes: p.data.breakMinutes, compOffExpiryDays: p.data.compOffExpiryDays, weeklyOffs, webClockIn: fd.get("webClockIn") === "on" };
  const db = await getDb();
  await db.insert(t.settings).values({ key: "attendance", value }).onConflictDoUpdate({ target: t.settings.key, set: { value, updatedAt: new Date() } });
  await audit({ actorId: v.id, actorLabel: v.name }, "SETTINGS", "settings", "attendance", "Updated attendance settings",
    Object.fromEntries(Object.keys(value).filter((k) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((value as Record<string, unknown>)[k])).map((k) => [k, { from: (before as Record<string, unknown>)[k], to: (value as Record<string, unknown>)[k] }])));
  return done("Settings saved.");
}

const HolidayForm = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"), name: z.string().trim().min(2, "Name the holiday").max(80) });

export async function addHoliday(_: AdminState, fd: FormData): Promise<AdminState> {
  const v = await requirePeopleAdmin();
  const p = HolidayForm.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const db = await getDb();
  const [row] = await db.insert(t.holidays).values(p.data).onConflictDoNothing().returning();
  if (!row) return { error: "There's already a holiday on that date." };
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "holiday", row.id, `Added holiday ${row.name} on ${row.date}`);
  return done(`Added ${row.name}.`);
}

export async function deleteHoliday(fd: FormData) {
  const v = await requirePeopleAdmin();
  const id = Number(fd.get("id"));
  const db = await getDb();
  const [row] = await db.delete(t.holidays).where(eq(t.holidays.id, id)).returning();
  if (row) await audit({ actorId: v.id, actorLabel: v.name }, "DELETE", "holiday", id, `Removed holiday ${row.name} on ${row.date}`);
  revalidatePath("/", "layout");
}

const TypeForm = z.object({ id: z.coerce.number().int().positive(), quota: z.coerce.number().min(0).max(366) });

export async function updateLeaveType(_: AdminState, fd: FormData): Promise<AdminState> {
  const v = await requirePeopleAdmin();
  const p = TypeForm.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const db = await getDb();
  const [before] = await db.select().from(t.leaveTypes).where(eq(t.leaveTypes.id, p.data.id));
  if (!before) return { error: "Leave type not found." };
  const set = {
    quota: String(p.data.quota),
    requiresApproval: fd.get("requiresApproval") === "on" ? 1 : 0,
    active: fd.get("active") === "on" ? 1 : 0,
    sandwich: fd.get("sandwich") === "on" ? 1 : 0,
    allowNegative: fd.get("allowNegative") === "on" ? 1 : 0,
  };
  await db.update(t.leaveTypes).set(set).where(eq(t.leaveTypes.id, before.id));
  const changes = Object.fromEntries(Object.entries(set).filter(([k, val]) => String((before as Record<string, unknown>)[k]) !== String(val)).map(([k, val]) => [k, { from: (before as Record<string, unknown>)[k], to: val }]));
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "leave_type", before.id, `Updated ${before.name}`, changes);
  return done(`${before.name} saved.`);
}

const AdjForm = z.object({
  employeeId: z.coerce.number().int().positive("Pick an employee"),
  leaveTypeId: z.coerce.number().int().positive("Pick a leave type"),
  days: z.coerce.number().refine((n) => n !== 0 && Math.abs(n) <= 60, "Days must be between -60 and 60, not zero"),
  reason: z.string().trim().min(3, "Add a reason").max(300),
});

export async function addLeaveAdjustment(_: AdminState, fd: FormData): Promise<AdminState> {
  const v = await requirePeopleAdmin();
  const p = AdjForm.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const db = await getDb();
  const [emp] = await db.select().from(t.employees).where(eq(t.employees.id, p.data.employeeId));
  const [type] = await db.select().from(t.leaveTypes).where(eq(t.leaveTypes.id, p.data.leaveTypeId));
  if (!emp || !type) return { error: "Employee or leave type not found." };
  const isCompOff = type.accrual === "credits_only";
  const settings = await getSettings();
  const today = todayIST();
  const expires = isCompOff && p.data.days > 0 ? new Date(Date.parse(today) + settings.compOffExpiryDays * 86400000).toISOString().slice(0, 10) : null;
  await db.insert(t.leaveCredits).values({ employeeId: emp.id, leaveTypeId: type.id, days: String(p.data.days), effectiveOn: today, expiresOn: expires, reason: p.data.reason, createdById: v.id });
  await audit({ actorId: v.id, actorLabel: v.name }, "LEAVE_ADJUST", "leave_credit", emp.id, `${p.data.days > 0 ? "+" : ""}${p.data.days} ${type.name} for ${emp.displayName}: ${p.data.reason}`);
  return done(`Adjusted ${type.name} for ${emp.displayName} by ${p.data.days > 0 ? "+" : ""}${p.data.days}.`);
}
