import { z } from "zod";

/** Onboarding settings (Org → Onboarding → Settings). Stored in the settings table under "onboarding". */
export const onboardingSettings = z.object({
  documents: z.array(z.object({ name: z.string().trim().min(2).max(80), required: z.boolean() })).max(30).default([
    { name: "PAN card", required: true }, { name: "Aadhaar card", required: true }, { name: "Passport-size photo", required: true },
    { name: "Highest education certificate", required: true }, { name: "Last 3 months' payslips", required: false },
    { name: "Relieving letter from last employer", required: false }, { name: "Bank account proof (cancelled cheque)", required: true },
  ]),
  offerTemplate: z.string().max(8000).default(`Dear {{first_name}},

We are delighted to offer you the position of {{job_title}} in the {{department}} team at ZOInvest, based in {{location}}.

Your joining date will be {{joining_date}}, and you will report to {{manager}}.

Your annual cost to company (CTC) will be {{ctc}}. A detailed salary structure will be shared with your appointment letter.

Please accept this offer on the candidate portal and upload the documents listed there before your joining date.

We look forward to welcoming you.

Warm regards,
HR Team, ZOInvest`),
  welcome: z.string().max(2000).default("Welcome to ZOInvest! We are glad to have you. Your manager and HR will walk you through your first week."),
  /** Status once the joining day arrives. */
  afterJoining: z.enum(["active", "probation"]).default("active"),
});
export type OnboardingSettings = z.infer<typeof onboardingSettings>;
export const readOnboardingSettings = (raw: unknown): OnboardingSettings => { const p = onboardingSettings.safeParse(raw ?? {}); return p.success ? p.data : onboardingSettings.parse({}); };

export const STAGE = {
  preboarding: ["Preboarding", "pri"], offer_released: ["Offer released", "Pending"], offer_accepted: ["Offer accepted", "Approved"],
  offer_declined: ["Offer declined", "Rejected"], hired: ["Hired", "ok"], archived: ["Archived", "neutral"],
} as const;
export const TASK_WHEN = { before_joining: "Before joining", joining_day: "Joining day", after_joining: "After joining" } as const;

export const PLACEHOLDERS = ["first_name", "full_name", "job_title", "department", "location", "joining_date", "manager", "ctc"] as const;
export function fillOffer(tpl: string, v: Partial<Record<(typeof PLACEHOLDERS)[number], string>>) {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => (v as Record<string, string>)[k] || m);
}
