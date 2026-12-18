import { z } from "zod";

/**
 * A time tracking policy's rules. Shared by the editor (browser), the server checks and the summary page.
 * Every field has a default, so older saved policies keep working when a rule is added.
 */
const per = z.enum(["week", "month", "quarter", "year"]);
export type Per = z.infer<typeof per>;
const limit = (n: number, p: Per) => z.object({ on: z.boolean(), n: z.number().int().min(0).max(366), per }).default({ on: false, n, per: p });

const workRule = z.object({
  allowed: z.boolean().default(true),
  halfDay: z.boolean().default(false),
  attachment: z.boolean().default(false),
  /** Let people clock in/out from the browser on a day with this request approved. */
  clock: z.boolean().default(false),
  maxDays: limit(7, "year"),
  maxTimes: limit(1, "week"),
  past: z.boolean().default(true),
  pastLimit: z.object({ on: z.boolean(), n: z.number().int().min(0).max(366) }).default({ on: false, n: 1 }),
  notice: z.object({ on: z.boolean(), days: z.number().int().min(0).max(90), workDays: z.number().int().min(0).max(60) }).default({ on: false, days: 1, workDays: 0 }),
  weekdays: z.object({ on: z.boolean(), days: z.array(z.number().int().min(0).max(6)) }).default({ on: false, days: [] }),
  /** Approved automatically until requests exceed n per period. */
  approvalOver: limit(1, "week"),
});

export const policyConfig = z.object({
  biometric: z.boolean().default(true),
  forgotCard: z.boolean().default(false),
  web: z.boolean().default(true),
  remote: z.object({
    allowed: z.boolean(), comment: z.boolean(), approval: z.boolean(),
    geo: z.object({ on: z.boolean(), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), radius: z.number().int().min(50).max(50000) }),
  }).default({ allowed: false, comment: false, approval: false, geo: { on: false, lat: 0, lng: 0, radius: 200 } }),
  wfh: workRule.default(workRule.parse({})),
  od: workRule.default(workRule.parse({})),
  reg: z.object({ allowed: z.boolean(), daysBack: z.number().int().min(0).max(366), max: limit(3, "month") }).default({ allowed: true, daysBack: 60, max: { on: false, n: 3, per: "month" } }),
  partial: z.object({
    late: z.boolean(), early: z.boolean(), mid: z.boolean(),
    limit: z.object({ on: z.boolean(), by: z.enum(["minutes", "requests"]), n: z.number().int().min(1).max(5000), per }),
  }).default({ late: true, early: true, mid: true, limit: { on: false, by: "minutes", n: 240, per: "month" } }),
});

export type PolicyConfig = z.infer<typeof policyConfig>;
export type WorkRule = PolicyConfig["wfh"];
/** Matches how the HRMS behaved before policies existed. */
export const DEFAULT_POLICY: PolicyConfig = policyConfig.parse({});
export const readPolicy = (raw: unknown): PolicyConfig => { const p = policyConfig.safeParse(raw ?? {}); return p.success ? p.data : DEFAULT_POLICY; };

/** The bits the employee's screens need. */
export type RequestRules = { regularize: boolean; wfh: boolean; on_duty: boolean; late: boolean; early: boolean; mid: boolean; wfhHalf: boolean; odHalf: boolean; wfhFile: boolean; odFile: boolean };
export const requestRules = (c: PolicyConfig): RequestRules => ({
  regularize: c.reg.allowed, wfh: c.wfh.allowed, on_duty: c.od.allowed, late: c.partial.late, early: c.partial.early, mid: c.partial.mid,
  wfhHalf: c.wfh.halfDay, odHalf: c.od.halfDay, wfhFile: c.wfh.attachment, odFile: c.od.attachment,
});
export type ClockAccess = { mode: "web" | "remote"; comment: boolean; approval: boolean } | null;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** Plain-English lines for the summary page. */
export function describeWork(r: WorkRule, what: string): string[] {
  if (!r.allowed) return [];
  return [
    r.halfDay ? "Half-day requests allowed" : "Full days only",
    r.attachment ? "Attachment required" : "",
    r.clock ? `Can clock in/out online on an approved ${what} day` : "",
    r.maxDays.on ? `At most ${s(r.maxDays.n, "day")} a ${r.maxDays.per}` : "",
    r.maxTimes.on ? `At most ${s(r.maxTimes.n, "request")} a ${r.maxTimes.per}` : "",
    !r.past ? "No past-dated requests" : r.pastLimit.on ? `Past-dated up to ${s(r.pastLimit.n, "calendar day")} back` : "Past-dated requests allowed",
    r.notice.on ? `${s(r.notice.days, "calendar day")} prior notice${r.notice.workDays ? `, with at least ${s(r.notice.workDays, "working day")}` : ""}` : "",
    r.weekdays.on ? `Only on ${r.weekdays.days.map((d) => DAYS[d]).join(", ")}` : "",
    r.approvalOver.on ? `Approval needed only beyond ${s(r.approvalOver.n, "request")} a ${r.approvalOver.per}` : "Every request needs approval",
  ].filter(Boolean);
}
