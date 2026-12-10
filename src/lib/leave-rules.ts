/**
 * Leave arithmetic shared by the browser (live preview) and the server (the number that counts).
 * Ported from the Apps Script HRMS so balances match the Leave Tracker sheet.
 */
import { addDays, dowOf } from "./dates";

export type Session = "First Half" | "Second Half";
export type LeaveDay = { date: string; portion: number; half: "" | Session; off: "" | "Weekly off" | "Holiday" };

/**
 * Every calendar day from `from` to `to`.
 * Sandwich rule: weekly offs and holidays inside the range count as leave (Fri→Mon = 4 days).
 * Without the sandwich rule they are kept in the list with portion 0.
 * Half days: From "Second Half" starts the leave at lunch; To "First Half" ends it at lunch.
 */
export function leaveDates(from: string, to: string, fromS: Session, toS: Session, holidays: Set<string>, weeklyOffs: number[], sandwich = true): LeaveDay[] {
  if (!from || !to || to < from) throw new Error("The end date must be on or after the start date.");
  if (from === to && fromS === "Second Half" && toS === "First Half") throw new Error("Invalid half-day selection.");
  const out: LeaveDay[] = [];
  for (let d = from, i = 0; d <= to && i < 400; d = addDays(d, 1), i++) {
    const off: LeaveDay["off"] = weeklyOffs.includes(dowOf(d)) ? "Weekly off" : holidays.has(d) ? "Holiday" : "";
    let portion = 1;
    let half: LeaveDay["half"] = "";
    if (from === to) {
      if (fromS === "First Half" && toS === "First Half") { portion = 0.5; half = "First Half"; }
      else if (fromS === "Second Half" && toS === "Second Half") { portion = 0.5; half = "Second Half"; }
    } else if (d === from && fromS === "Second Half") { portion = 0.5; half = "Second Half"; }
    else if (d === to && toS === "First Half") { portion = 0.5; half = "First Half"; }
    if (off && !sandwich) portion = 0;
    out.push({ date: d, portion, half, off });
  }
  return out;
}

export const totalDays = (days: LeaveDay[]) => Math.round(days.reduce((s, d) => s + d.portion, 0) * 100) / 100;

/** How much an attendance remark deducts from Earned Leave (same rule as the Leave Tracker formula). */
export function remarkDeduction(remark: string | null | undefined) {
  const r = String(remark || "").toLowerCase();
  if (!r || /cosec|bereavement/.test(r)) return 0;
  if (/half/.test(r)) return 0.5;
  if (/absent|leave/.test(r)) return 1;
  return 0;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
