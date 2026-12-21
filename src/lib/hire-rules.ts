import { z } from "zod";

/** Hire settings (Hire > Settings): hiring flow, archive reasons, sources, scorecard, job numbering. */
export const hireSettings = z.object({
  stages: z.array(z.string().trim().min(1).max(40)).min(1).max(12).default(["Sourced", "Screening", "Test", "Face to face Interview", "HR Round"]),
  archiveReasons: z.array(z.string().trim().min(1).max(60)).min(1).max(30).default([
    "Not a fit for the role", "Skills mismatch", "Salary expectations too high", "Candidate withdrew", "Did not turn up for interview",
    "Failed the test", "Notice period too long", "Offer declined", "Position filled", "Duplicate profile",
  ]),
  sources: z.array(z.string().trim().min(1).max(40)).min(1).max(30).default(["Added by recruiter", "Career site", "Employee referral", "LinkedIn", "Naukri", "IIMJobs", "Campus", "Consultant", "Internal job"]),
  scorecard: z.array(z.string().trim().min(1).max(60)).min(1).max(12).default(["Role knowledge", "Problem solving", "Communication", "Culture fit"]),
  jobPrefix: z.string().trim().regex(/^[A-Z]{2,6}$/, "Use 2–6 capital letters").default("JOB"),
  /** Days before someone archived from a job can apply again (reapplication cool-off). */
  coolOffDays: z.number().int().min(0).max(365).default(90),
});
export type HireSettings = z.infer<typeof hireSettings>;
export const readHireSettings = (raw: unknown): HireSettings => { const p = hireSettings.safeParse(raw ?? {}); return p.success ? p.data : hireSettings.parse({}); };

/** Fixed stages after a job's own flow. Archived is the exit at any point. */
export const PREBOARDING = "Preboarding";
export const HIRED = "Hired";
export const ARCHIVED = "Archived";
export const flowOf = (stages: string[]) => [...stages, PREBOARDING, HIRED];

export const REQ_STATUS: Record<string, [string, string]> = {
  pending: ["Pending approval", "warn"], approved: ["Approved", "ok"], rejected: ["Rejected", "bad"], filled: ["Filled", "pri"], closed: ["Closed", ""],
};
export const JOB_STATUS: Record<string, [string, string]> = { open: ["Open", "ok"], on_hold: ["On hold", "warn"], closed: ["Closed", ""], filled: ["Filled", "pri"] };
export const VISIBILITY: Record<string, [string, string]> = { online: ["Online", "ok"], offline: ["Offline", ""], confidential: ["Confidential", "bad"] };
export const RECO: Record<string, [string, string]> = { strong_yes: ["Strong yes", "ok"], yes: ["Yes", "ok"], no: ["No", "bad"], strong_no: ["Strong no", "bad"] };
export const MODE = { video: "Video call", in_person: "In person", phone: "Phone" } as const;
export const EMP_TYPE = { full_time: "Full time", intern: "Intern", contract: "Contract", consultant: "Consultant" } as const;

/** "₹12,00,000" from "1200000"; leaves anything that isn't a plain number as typed. */
export function inr(v: string | number | null | undefined) {
  if (v == null || v === "") return "";
  const s = String(v).replace(/[,\s₹]/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return String(v);
  return `₹${Number(s).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

/** Background verification status: label and pill class. */
export const BGV_LABEL: Record<string, [string, string]> = { not_started: ["Not started", ""], in_progress: ["In progress", "pri"], clear: ["Clear", "ok"], discrepancy: ["Discrepancy", "bad"] };
