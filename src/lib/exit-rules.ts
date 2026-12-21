import { z } from "zod";

/** Exit settings (Org → Exits → Exit Settings). Kept in the settings table, so HR changes them without code. */
export const exitSettings = z.object({
  allowResign: z.boolean().default(true),
  allowWithdraw: z.boolean().default(true),
  allowEarlyLwd: z.boolean().default(true),
  showStatus: z.boolean().default(true),
  /** Approval: the request waits for each reviewer. Acknowledgement: reviewers are told, and it goes ahead at once. */
  review: z.enum(["approval", "acknowledgement"]).default("approval"),
  approvers: z.array(z.enum(["manager", "hr"])).min(1).max(2).default(["manager", "hr"]),
  terminationApproval: z.boolean().default(true),
  resignationReasons: z.array(z.string().trim().min(2).max(80)).max(40).default([
    "Better opportunity", "Higher studies", "Personal reasons", "Relocation", "Health reasons", "Career change", "Compensation", "Work environment", "Other",
  ]),
  terminationReasons: z.array(z.string().trim().min(2).max(80)).max(40).default([
    "Absconding", "Performance", "Misconduct", "Medical condition", "Death", "Redundancy", "End of contract", "Other",
  ]),
  /** Notice period in days, by employment type. */
  noticeDays: z.object({ full_time: z.number().int().min(0).max(180), intern: z.number().int().min(0).max(180), contract: z.number().int().min(0).max(180), consultant: z.number().int().min(0).max(180) })
    .default({ full_time: 30, intern: 15, contract: 15, consultant: 15 }),
  /** The notice date counts as day one of the notice period. */
  countNoticeDay: z.boolean().default(true),
  /** If the last working day falls on a weekly off or holiday: move it before, after, or leave it. */
  lwdOnOff: z.enum(["before", "after", "keep"]).default("before"),
  surveyDefault: z.boolean().default(true),
});
export type ExitSettings = z.infer<typeof exitSettings>;
export const DEFAULT_EXIT: ExitSettings = exitSettings.parse({});
export const readExitSettings = (raw: unknown): ExitSettings => { const p = exitSettings.safeParse(raw ?? {}); return p.success ? p.data : DEFAULT_EXIT; };

export type ExitStatus = "under_review" | "in_progress" | "exited" | "retained" | "withdrawn";
export const EXIT_STATUS: Record<ExitStatus, [string, string]> = {
  under_review: ["Under review", "Pending"], in_progress: ["Exit in progress", "pri"], exited: ["Exited", "neutral"], retained: ["Retained", "Approved"], withdrawn: ["Withdrawn", "Cancelled"],
};
export const TASK_STATUS = { not_started: "Not started", in_progress: "In progress", done: "Done" } as const;
export const OWNER = { employee: "Employee", manager: "Reporting manager", hr: "HR" } as const;

export const SURVEY: { key: string; q: string; kind: "choice" | "rating" | "text"; options?: string[] }[] = [
  { key: "reason", q: "What is the main reason you are leaving?", kind: "choice", options: ["Better opportunity", "Compensation", "Growth and learning", "Manager", "Work environment", "Work-life balance", "Personal reasons", "Higher studies", "Other"] },
  { key: "manager", q: "How would you rate your relationship with your manager?", kind: "rating" },
  { key: "growth", q: "How well did the role help you grow?", kind: "rating" },
  { key: "culture", q: "How would you rate the culture at ZOInvest?", kind: "rating" },
  { key: "rejoin", q: "Would you consider working with us again?", kind: "choice", options: ["Yes", "Maybe", "No"] },
  { key: "improve", q: "What is one thing we should change?", kind: "text" },
  { key: "other", q: "Anything else you would like to share?", kind: "text" },
];
