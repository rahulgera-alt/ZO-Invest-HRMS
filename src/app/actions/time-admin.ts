"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { getCoreState } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { getSettings } from "@/lib/settings";
import { typesFor } from "@/lib/leave";
import { normTime, todayIST } from "@/lib/dates";

export type AdminState = { ok?: string; error?: string } | undefined;
const done = (ok: string) => { revalidatePath("/", "layout"); return { ok }; };

const SettingsForm = z.object({ shiftStart: z.string(), shiftEnd: z.string(), graceMinutes: z.coerce.number().int().min(0).max(120), breakMinutes: z.coerce.number().int().min(0).max(240), compOffExpiryDays: z.coerce.number().int().min(7).max(365) });

export async function saveAttendanceSettings(_: AdminState, fd: FormData): Promise<AdminState> {
  const v = await requirePeopleAdmin();
  const p = SettingsForm.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const shiftStart = normTime(p.data.shiftStart), shiftEnd = normTime(p.data.shiftEnd);
  if (!shiftStart || !shiftEnd || shiftEnd <= shiftStart) return { error: "Shift end must be after shift start." };
  const weeklyOffs = fd.getAll("weeklyOffs").map(Number).filter((n) => n >= 0 && n <= 6);
  const before = await getSettings();
  const value = { ...before, shiftStart, shiftEnd, graceMinutes: p.data.graceMinutes, breakMinutes: p.data.breakMinutes, compOffExpiryDays: p.data.compOffExpiryDays, weeklyOffs };
  await backendJson("PUT", "/api/hrms/settings/attendance", { value });
  await audit({ actorId: v.id, actorLabel: v.name }, "SETTINGS", "settings", "attendance", "Updated attendance settings");
  return done("Settings saved.");
}

const HolidayForm = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"), name: z.string().trim().min(2, "Name the holiday").max(80) });

export async function addHoliday(_: AdminState, fd: FormData): Promise<AdminState> {
  const v = await requirePeopleAdmin();
  const p = HolidayForm.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const row = await backendJson<{ externalId: string }>("POST", "/api/hrms/time/holidays", p.data);
  await audit({ actorId: v.id, actorLabel: v.name }, "CREATE", "holiday", row.externalId, `Added holiday ${p.data.name} on ${p.data.date}`);
  return done(`Added ${p.data.name}.`);
}

export async function deleteHoliday(fd: FormData) {
  const v = await requirePeopleAdmin();
  const id = String(fd.get("id") ?? "").trim();
  await backendJson("DELETE", `/api/hrms/time/holidays/${encodeURIComponent(id)}`);
  await audit({ actorId: v.id, actorLabel: v.name }, "DELETE", "holiday", id, `Removed holiday ${id}`);
  revalidatePath("/", "layout");
}

const AdjForm = z.object({ employeeId: z.string().min(1, "Pick an employee"), leaveTypeId: z.string().min(1, "Pick a leave type"), days: z.coerce.number().refine((n) => n !== 0 && Math.abs(n) <= 60, "Days must be between -60 and 60, not zero"), reason: z.string().trim().min(3, "Add a reason").max(300) });

export async function addLeaveAdjustment(_: AdminState, fd: FormData): Promise<AdminState> {
  const v = await requirePeopleAdmin();
  const p = AdjForm.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const { employees } = await getCoreState();
  const emp = employees.find((e) => e.id === p.data.employeeId);
  if (!emp) return { error: "Employee not found." };
  const type = (await typesFor(emp.id)).find((x) => x.id === p.data.leaveTypeId);
  if (!type || type.accrual === "unlimited") return { error: "That leave type can't be adjusted for this employee." };
  const settings = await getSettings();
  const today = todayIST();
  const expiresOn = type.accrual === "credits_only" && p.data.days > 0 ? new Date(Date.parse(today) + settings.compOffExpiryDays * 86400000).toISOString().slice(0, 10) : undefined;
  await backendJson("POST", "/api/hrms/leave/credits", { employeeId: emp.id, leaveTypeId: type.id, days: p.data.days, effectiveOn: today, expiresOn, reason: p.data.reason });
  await audit({ actorId: v.id, actorLabel: v.name }, "LEAVE_ADJUST", "leave_credit", emp.id, `${p.data.days > 0 ? "+" : ""}${p.data.days} ${type.name} for ${emp.displayName}: ${p.data.reason}`);
  return done(`Adjusted ${type.name} for ${emp.displayName} by ${p.data.days > 0 ? "+" : ""}${p.data.days}.`);
}
