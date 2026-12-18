/** Leave plan rules shared by the admin screens (browser) and the server. */
import { n2, plural } from "./fmt";

export type LeaveKind = "regular" | "unpaid" | "comp_off" | "incident";
export const LEAVE_KINDS: { value: LeaveKind; label: string; hint: string }[] = [
  { value: "regular", label: "Regular", hint: "Earned, sick, casual and similar leave" },
  { value: "unpaid", label: "Unpaid", hint: "Leave without pay, deducted from salary" },
  { value: "comp_off", label: "Compensatory off", hint: "Earned by working on a weekly off or holiday" },
  { value: "incident", label: "Incident based", hint: "Maternity, paternity, bereavement, marriage" },
];
export const kindLabel = (k: string) => LEAVE_KINDS.find((x) => x.value === k)?.label ?? "Regular";

export type Accrual = "monthly_upfront" | "annual_fixed" | "credits_only" | "unlimited";
export type YearEnd = "reset" | "carry" | "encash";
/** How a leave type may be credited, by category. */
export const accrualsFor = (k: string): Accrual[] => (k === "comp_off" ? ["credits_only"] : k === "unpaid" ? ["unlimited", "annual_fixed"] : ["monthly_upfront", "annual_fixed", "unlimited"]);
export const ACCRUAL_LABEL: Record<Accrual, string> = {
  monthly_upfront: "Credited every month", annual_fixed: "Full quota at the start of the year", credits_only: "Earned through comp off requests", unlimited: "Unlimited",
};
export const hasYearEnd = (a: string) => a === "monthly_upfront" || a === "annual_fixed";

export const quotaText = (a: string, quota: number) =>
  a === "monthly_upfront" ? `${n2(quota * 12)} Days (${n2(quota)} a month)` : a === "annual_fixed" ? plural(quota, "Day") : a === "credits_only" ? "As earned" : "Unlimited";
export const yearEndText = (a: string, rule: string, cap: number | null) =>
  !hasYearEnd(a) ? "Not applicable" : rule === "reset" ? "Reset to zero" : `${rule === "carry" ? "Carry forward" : "Encash"} ${cap == null ? "all" : `up to ${plural(cap, "day")}`}${cap == null ? "" : ", rest lapses"}`;

const r2 = (n: number) => Math.round(n * 100) / 100;
/** What the rule does to a closing balance. A negative balance is never encashed or wiped. */
export function splitClosing(closing: number, rule: string, cap: number | null) {
  const bal = Math.max(0, closing);
  const keep = rule === "reset" ? 0 : cap == null ? bal : Math.min(bal, cap);
  const carried = rule === "carry" ? r2(keep) : 0, encashed = rule === "encash" ? r2(keep) : 0;
  return { carried, encashed, lapsed: r2(bal - carried - encashed) };
}
