import "server-only";
import { cache } from "react";
import { getCoreState } from "@/lib/api-store";
import { DEFAULT_SETTINGS, type AttendanceSettings } from "./settings-defaults";

export { DEFAULT_SETTINGS, type AttendanceSettings };

export const getSettings = cache(async (): Promise<AttendanceSettings> => {
  const { settings } = await getCoreState();
  return { ...DEFAULT_SETTINGS, ...((settings.attendance as Partial<AttendanceSettings>) ?? {}) };
});

export const getHolidays = cache(async () => {
  const { holidays } = await getCoreState();
  return { list: holidays, set: new Set(holidays.map((h) => h.date)), byDate: new Map(holidays.map((h) => [h.date, h.name])) };
});
