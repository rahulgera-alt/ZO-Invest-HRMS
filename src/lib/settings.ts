import "server-only";
import { cache } from "react";
import { getDb, t } from "@/db";
import { DEFAULT_SETTINGS, type AttendanceSettings } from "./settings-defaults";

export { DEFAULT_SETTINGS, type AttendanceSettings };

export const getSettings = cache(async (): Promise<AttendanceSettings> => {
  const db = await getDb();
  const rows = await db.select().from(t.settings);
  const row = rows.find((r) => r.key === "attendance");
  return { ...DEFAULT_SETTINGS, ...((row?.value as Partial<AttendanceSettings>) ?? {}) };
});

export const getHolidays = cache(async () => {
  const db = await getDb();
  const rows = await db.select().from(t.holidays).orderBy(t.holidays.date);
  return { list: rows, set: new Set(rows.map((h) => h.date)), byDate: new Map(rows.map((h) => [h.date, h.name])) };
});
