import {
  pgTable,
  pgEnum,
  text,
  integer,
  date,
  timestamp,
  jsonb,
  serial,
  uniqueIndex,
  index,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

/* ─────────────── Enums ─────────────── */

/** Access role. "Manager" is not a role: anyone with direct reports gets manager views. */
export const roleEnum = pgEnum("role", ["employee", "hr", "admin"]);
export const empStatusEnum = pgEnum("employee_status", ["onboarding", "probation", "active", "notice", "exited"]);
export const employmentTypeEnum = pgEnum("employment_type", ["full_time", "intern", "contract", "consultant"]);
export const inboxStatusEnum = pgEnum("inbox_status", ["pending", "done", "dismissed"]);

/* ─────────────── Org structure ─────────────── */

export const departments = pgTable("departments", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  parentId: integer("parent_id").references((): AnyPgColumn => departments.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("departments_name_parent").on(t.name, t.parentId)]);

export const locations = pgTable("locations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  city: text("city"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/* ─────────────── Employee master ─────────────── */

export const employees = pgTable("employees", {
  id: serial("id").primaryKey(),
  /** Human-facing employee number, e.g. ZOI-0001. Every module keys on this, never on name. */
  code: text("code").notNull().unique(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull().default(""),
  displayName: text("display_name").notNull(),
  /** Sign-in email (any domain), used with the password in `credentials`. Nullable until HR fills it in. */
  email: text("email").unique(),
  personalEmail: text("personal_email"),
  phone: text("phone"),
  designation: text("designation"),
  departmentId: integer("department_id").references(() => departments.id),
  locationId: integer("location_id").references(() => locations.id),
  managerId: integer("manager_id").references((): AnyPgColumn => employees.id),
  role: roleEnum("role").notNull().default("employee"),
  status: empStatusEnum("status").notNull().default("active"),
  employmentType: employmentTypeEnum("employment_type").notNull().default("full_time"),
  dateOfJoining: date("date_of_joining"),
  dateOfBirth: date("date_of_birth"),
  exitDate: date("exit_date"),
  gender: text("gender"),
  /** Time tracking policy; null = the default policy. */
  timePolicyId: integer("time_policy_id").references((): AnyPgColumn => timePolicies.id),
  /** Leave plan; null = the default plan. */
  leavePlanId: integer("leave_plan_id").references((): AnyPgColumn => leavePlans.id),
  /** User ID on the COSEC biometric system; COSEC sync matches on this. */
  biometricId: text("biometric_id").unique(),
  /** Free-form extras from imports (sheet row, legacy ids). Never shown raw to employees. */
  meta: jsonb("meta").$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("employees_manager").on(t.managerId),
  index("employees_department").on(t.departmentId),
]);

/* ─────────────── Audit log ─────────────── */

/** Append-only. Every write in every module records who did what to which record. */
export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
  actorId: integer("actor_id").references(() => employees.id),
  actorLabel: text("actor_label").notNull(),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id"),
  summary: text("summary").notNull(),
  changes: jsonb("changes").$type<Record<string, { from: unknown; to: unknown }>>(),
}, (t) => [index("audit_at").on(t.at), index("audit_entity").on(t.entity, t.entityId)]);

/* ─────────────── Inbox ─────────────── */

/**
 * One queue for every module. A module creates an item when someone has to act
 * (approve leave, finish an onboarding task, fill missing data) and closes it when done.
 */
export const inboxItems = pgTable("inbox_items", {
  id: serial("id").primaryKey(),
  /** Module + task kind, e.g. "people.missing_email", "leave.approval". */
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  body: text("body"),
  /** Who must act. Null + role means "anyone with that role". */
  assigneeId: integer("assignee_id").references(() => employees.id),
  assigneeRole: roleEnum("assignee_role"),
  /** Who or what the task is about. */
  subjectId: integer("subject_id").references(() => employees.id),
  link: text("link"),
  status: inboxStatusEnum("status").notNull().default("pending"),
  dedupeKey: text("dedupe_key").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  closedById: integer("closed_by_id").references(() => employees.id),
  closeNote: text("close_note"),
}, (t) => [index("inbox_assignee").on(t.assigneeId, t.status), index("inbox_role").on(t.assigneeRole, t.status)]);

/* ─────────────── Phase 2: Time & Leave ─────────────── */

/** Org-wide settings (shift timings, weekly offs, web clock-in). One row per key. */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const holidays = pgTable("holidays", {
  id: serial("id").primaryKey(),
  date: date("date").notNull().unique(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * One row per employee per day that has any data. Status is not stored: it is derived from
 * times + remark + holidays + leave requests (src/lib/attendance.ts), exactly like the Apps Script HRMS.
 */
export const attendanceDays = pgTable("attendance_days", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  date: date("date").notNull(),
  firstIn: text("first_in"),
  lastOut: text("last_out"),
  /** [[HH:MM:SS, "IN"|"OUT", source]] */
  punches: jsonb("punches").$type<[string, "IN" | "OUT", string][]>().default([]).notNull(),
  /** Present, WFH, On Duty, Absent, Leave, Leave - First Half, Holiday, Cosec issue, or free text from the sheet. */
  remark: text("remark"),
  /** Regularization / admin comment. */
  note: text("note"),
  /** Where the last change came from: sheet | cosec | web | regularized | request. */
  source: text("source").notNull().default("sheet"),
  /** Admin-regularized days are never overwritten by COSEC sync. */
  locked: integer("locked").notNull().default(0),
  updatedById: integer("updated_by_id").references(() => employees.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("attendance_emp_date").on(t.employeeId, t.date), index("attendance_date").on(t.date)]);

export const accrualEnum = pgEnum("accrual", ["monthly_upfront", "annual_fixed", "credits_only", "unlimited"]);

export const leaveTypes = pgTable("leave_types", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  paid: integer("paid").notNull().default(1),
  /** Category: regular | unpaid | comp_off | incident. */
  kind: text("kind").notNull().default("regular"),
  /** Quota and rules below are only starting values: what applies to people is set per plan in leave_plan_types. */
  accrual: accrualEnum("accrual").notNull(),
  /** monthly_upfront: days credited on the 1st (joining month prorated). annual_fixed: days per calendar year. */
  quota: text("quota").notNull().default("0"),
  /** Absent days (and leave marked directly on attendance) are deducted from this type. */
  deductsAbsence: integer("deducts_absence").notNull().default(0),
  /** Weekly offs / holidays inside the leave range count as leave. */
  sandwich: integer("sandwich").notNull().default(1),
  allowHalfDay: integer("allow_half_day").notNull().default(1),
  allowNegative: integer("allow_negative").notNull().default(0),
  /** 0 = recorded immediately (no approval). 1 = manager approves in the Inbox. */
  requiresApproval: integer("requires_approval").notNull().default(0),
  policy: text("policy"),
  sort: integer("sort").notNull().default(0),
  active: integer("active").notNull().default(1),
});

/** A leave plan bundles leave types with a quota and year-end rule, and is assigned to employees. Year: Jan - Dec. */
export const leavePlans = pgTable("leave_plans", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description"),
  isDefault: integer("is_default").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const leavePlanTypes = pgTable("leave_plan_types", {
  id: serial("id").primaryKey(),
  planId: integer("plan_id").notNull().references(() => leavePlans.id, { onDelete: "cascade" }),
  leaveTypeId: integer("leave_type_id").notNull().references(() => leaveTypes.id),
  /** 0 = added but "Not Setup": employees don't see it yet. */
  configured: integer("configured").notNull().default(0),
  accrual: accrualEnum("accrual").notNull(),
  quota: text("quota").notNull().default("0"),
  deductsAbsence: integer("deducts_absence").notNull().default(0),
  sandwich: integer("sandwich").notNull().default(1),
  allowHalfDay: integer("allow_half_day").notNull().default(1),
  allowNegative: integer("allow_negative").notNull().default(0),
  requiresApproval: integer("requires_approval").notNull().default(1),
  yearEnd: text("year_end").$type<"reset" | "carry" | "encash">().notNull().default("reset"),
  /** Most days carried forward or encashed; null = all. */
  yearEndCap: text("year_end_cap"),
}, (t) => [uniqueIndex("leave_plan_type").on(t.planId, t.leaveTypeId)]);

/** Result of year-end processing: one row per employee, leave type and year, so a year can't be processed twice. */
export const leaveYearEnd = pgTable("leave_year_end", {
  id: serial("id").primaryKey(),
  planId: integer("plan_id").references(() => leavePlans.id, { onDelete: "set null" }),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  leaveTypeId: integer("leave_type_id").notNull().references(() => leaveTypes.id),
  year: integer("year").notNull(),
  closing: text("closing").notNull(),
  carried: text("carried").notNull(),
  encashed: text("encashed").notNull(),
  lapsed: text("lapsed").notNull(),
  processedById: integer("processed_by_id").references(() => employees.id),
  processedAt: timestamp("processed_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("leave_year_end_once").on(t.employeeId, t.leaveTypeId, t.year)]);

export type LeaveDay = { date: string; portion: number; half: "" | "First Half" | "Second Half"; off: "" | "Weekly off" | "Holiday" };

export const leaveRequests = pgTable("leave_requests", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  leaveTypeId: integer("leave_type_id").notNull().references(() => leaveTypes.id),
  fromDate: date("from_date").notNull(),
  fromSession: text("from_session").notNull(),
  toDate: date("to_date").notNull(),
  toSession: text("to_session").notNull(),
  days: text("days").notNull(),
  dates: jsonb("dates").$type<LeaveDay[]>().notNull(),
  note: text("note"),
  /** recorded = counted, no approval needed. */
  status: text("status").$type<"recorded" | "pending" | "approved" | "rejected" | "cancelled">().notNull(),
  createdById: integer("created_by_id").references(() => employees.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  decidedById: integer("decided_by_id").references(() => employees.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNote: text("decision_note"),
  cancelledById: integer("cancelled_by_id").references(() => employees.id),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelNote: text("cancel_note"),
  legacyId: text("legacy_id").unique(),
}, (t) => [index("leave_emp").on(t.employeeId, t.status)]);

/** Manual adjustments and comp-off credits (positive) or debits (negative). */
export const leaveCredits = pgTable("leave_credits", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  leaveTypeId: integer("leave_type_id").notNull().references(() => leaveTypes.id),
  days: text("days").notNull(),
  effectiveOn: date("effective_on").notNull(),
  expiresOn: date("expires_on"),
  reason: text("reason").notNull(),
  /** manual | opening (initial adjustment) | year_end | comp_off */
  source: text("source").notNull().default("manual"),
  createdById: integer("created_by_id").references(() => employees.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Time tracking policies: how attendance is captured and what employees may request. Rules live in src/lib/policy-config.ts. */
export const timePolicies = pgTable("time_policies", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description"),
  config: jsonb("config").$type<Record<string, unknown>>().default({}).notNull(),
  isDefault: integer("is_default").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type AttendanceRequestKind = "regularize" | "wfh" | "on_duty" | "partial_day" | "comp_off" | "remote";

/** Employee requests that a manager/admin approves in the Inbox. */
export const attendanceRequests = pgTable("attendance_requests", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  kind: text("kind").$type<AttendanceRequestKind>().notNull(),
  fromDate: date("from_date").notNull(),
  toDate: date("to_date").notNull(),
  /** regularize: {firstIn,lastOut,status}; partial_day: {minutes, when}; comp_off: {portion} */
  payload: jsonb("payload").$type<Record<string, string | number>>().default({}).notNull(),
  reason: text("reason").notNull(),
  status: text("status").$type<"pending" | "approved" | "rejected" | "cancelled">().notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  decidedById: integer("decided_by_id").references(() => employees.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNote: text("decision_note"),
}, (t) => [index("att_req_emp").on(t.employeeId, t.status)]);

export type Employee = typeof employees.$inferSelect;
export type Department = typeof departments.$inferSelect;
export type Location = typeof locations.$inferSelect;
export type InboxItem = typeof inboxItems.$inferSelect;
export type AuditEntry = typeof auditLog.$inferSelect;
export type AttendanceDay = typeof attendanceDays.$inferSelect;
export type LeaveType = typeof leaveTypes.$inferSelect;
export type LeaveRequest = typeof leaveRequests.$inferSelect;
export type AttendanceRequest = typeof attendanceRequests.$inferSelect;
export type Holiday = typeof holidays.$inferSelect;

/* ─────────────── Files (small documents stored in Postgres, base64) ─────────────── */

/** Policy PDFs, receipts, quick-link documents. Kept in the database so the app needs no separate blob store; capped at 4 MB per file. */
export const files = pgTable("files", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  data: text("data").notNull(),
  uploadedById: integer("uploaded_by_id").references(() => employees.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/* ─────────────── Home: quick links + feed ─────────────── */

/** link = any URL (new tab) · form = Google Form (opens inside the HRMS) · file = uploaded document. */
export const quickLinks = pgTable("quick_links", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  kind: text("kind").$type<"link" | "form" | "file">().notNull(),
  url: text("url"),
  fileId: integer("file_id").references(() => files.id),
  sort: integer("sort").notNull().default(0),
  active: integer("active").notNull().default(1),
  createdById: integer("created_by_id").references(() => employees.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type PostKind = "post" | "poll" | "praise" | "announcement";
export type PostPayload = { options?: string[]; closesOn?: string; to?: number[]; badge?: string; title?: string };

/** Home feed. departmentId null = whole organisation. Announcements are admin-only and expire. */
export const posts = pgTable("posts", {
  id: serial("id").primaryKey(),
  kind: text("kind").$type<PostKind>().notNull(),
  authorId: integer("author_id").notNull().references(() => employees.id),
  departmentId: integer("department_id").references(() => departments.id),
  body: text("body").notNull(),
  payload: jsonb("payload").$type<PostPayload>().default({}).notNull(),
  expiresOn: date("expires_on"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (t) => [index("posts_created").on(t.createdAt)]);

export const postLikes = pgTable("post_likes", {
  postId: integer("post_id").notNull().references(() => posts.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("post_likes_uniq").on(t.postId, t.employeeId)]);

export const postComments = pgTable("post_comments", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").notNull().references(() => posts.id),
  authorId: integer("author_id").notNull().references(() => employees.id),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("post_comments_post").on(t.postId)]);

export const pollVotes = pgTable("poll_votes", {
  postId: integer("post_id").notNull().references(() => posts.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  option: integer("option").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("poll_votes_uniq").on(t.postId, t.employeeId)]);

/* ─────────────── Org: documents & policies ─────────────── */

export const documents = pgTable("documents", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  category: text("category").notNull().default("Policies"),
  description: text("description"),
  fileId: integer("file_id").notNull().references(() => files.id),
  /** Employees must click "I have read this". */
  requiresAck: integer("requires_ack").notNull().default(0),
  active: integer("active").notNull().default(1),
  publishedById: integer("published_by_id").references(() => employees.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const documentAcks = pgTable("document_acks", {
  documentId: integer("document_id").notNull().references(() => documents.id),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("document_acks_uniq").on(t.documentId, t.employeeId)]);

/* ─────────────── Me: expense, travel, performance ─────────────── */

export type ClaimStatus = "pending" | "approved" | "rejected" | "cancelled" | "paid";

export const travelRequests = pgTable("travel_requests", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  purpose: text("purpose").notNull(),
  fromCity: text("from_city").notNull(),
  toCity: text("to_city").notNull(),
  departDate: date("depart_date").notNull(),
  returnDate: date("return_date").notNull(),
  mode: text("mode").notNull(),
  needsStay: integer("needs_stay").notNull().default(0),
  advance: text("advance").notNull().default("0"),
  notes: text("notes"),
  status: text("status").$type<ClaimStatus>().notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  decidedById: integer("decided_by_id").references(() => employees.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNote: text("decision_note"),
}, (t) => [index("travel_emp").on(t.employeeId, t.status)]);

export const expenseClaims = pgTable("expense_claims", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  category: text("category").notNull(),
  title: text("title").notNull(),
  amount: text("amount").notNull(),
  expenseDate: date("expense_date").notNull(),
  description: text("description"),
  receiptFileId: integer("receipt_file_id").references(() => files.id),
  travelId: integer("travel_id").references(() => travelRequests.id),
  status: text("status").$type<ClaimStatus>().notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  decidedById: integer("decided_by_id").references(() => employees.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNote: text("decision_note"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
}, (t) => [index("expense_emp").on(t.employeeId, t.status)]);

export type GoalStatus = "not_started" | "on_track" | "at_risk" | "behind" | "done";

export const goals = pgTable("goals", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  title: text("title").notNull(),
  description: text("description"),
  metric: text("metric"),
  weight: integer("weight").notNull().default(0),
  dueDate: date("due_date").notNull(),
  progress: integer("progress").notNull().default(0),
  status: text("status").$type<GoalStatus>().notNull().default("not_started"),
  createdById: integer("created_by_id").references(() => employees.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("goals_emp").on(t.employeeId)]);

export const goalCheckins = pgTable("goal_checkins", {
  id: serial("id").primaryKey(),
  goalId: integer("goal_id").notNull().references(() => goals.id),
  authorId: integer("author_id").notNull().references(() => employees.id),
  progress: integer("progress").notNull(),
  status: text("status").$type<GoalStatus>().notNull(),
  note: text("note").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("goal_checkins_goal").on(t.goalId)]);

/**
 * Password sign-in (replaces Google sign-in). Kept apart from `employees` so the hash never
 * travels with profile reads. Hash format: see lib/auth/password.ts.
 */
export const credentials = pgTable("credentials", {
  employeeId: integer("employee_id").primaryKey().references(() => employees.id, { onDelete: "cascade" }),
  passwordHash: text("password_hash").notNull(),
  failedCount: integer("failed_count").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  setById: integer("set_by_id").references(() => employees.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/* ─────────────── Forms: Feedback Box + Finance Helpdesk ─────────────── */

/**
 * One row per submitted form. employeeId is null for anonymous feedback (the sender chose not to share their name),
 * so the database itself never links that feedback to a person.
 */
export const formResponses = pgTable("form_responses", {
  id: serial("id").primaryKey(),
  form: text("form").$type<"feedback" | "finance">().notNull(),
  employeeId: integer("employee_id").references(() => employees.id),
  /** feedback: { to, category, message } · finance: { employeeCode, query } */
  data: jsonb("data").$type<Record<string, string>>().notNull(),
  fileId: integer("file_id").references(() => files.id),
  status: text("status").$type<"new" | "resolved">().notNull().default("new"),
  reply: text("reply"),
  resolvedById: integer("resolved_by_id").references(() => employees.id),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("form_responses_form").on(t.form, t.createdAt)]);

/* ─────────────── Exits (Org > Exits) ─────────────── */

export type ExitReviewer = { level: number; who: "manager" | "hr"; assigneeId: number | null; status: "waiting" | "pending" | "accepted" | "skipped"; byId?: number; by?: string; at?: string; note?: string };
export type ExitSurvey = Record<string, string>;

/**
 * One resignation or termination, from request to exited (or retained / withdrawn).
 * under_review → in_progress (serving notice, exit tasks) → exited. Retained and withdrawn end the request.
 */
export const exits = pgTable("exits", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  type: text("type").$type<"resignation" | "termination">().notNull(),
  status: text("status").$type<"under_review" | "in_progress" | "exited" | "retained" | "withdrawn">().notNull().default("under_review"),
  requestedById: integer("requested_by_id").references(() => employees.id),
  reason: text("reason").notNull(),
  comment: text("comment"),
  /** Resignation / termination notice date: day one of the notice period. */
  noticeDate: date("notice_date").notNull(),
  noticeDays: integer("notice_days").notNull(),
  /** As the notice period works it out. */
  policyLwd: date("policy_lwd").notNull(),
  /** What the employee asked for, if earlier. */
  preferredLwd: date("preferred_lwd"),
  lastWorkingDay: date("last_working_day").notNull(),
  reviewers: jsonb("reviewers").$type<ExitReviewer[]>().notNull().default([]),
  reviewNote: text("review_note"),
  reviewedById: integer("reviewed_by_id").references(() => employees.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  rehire: text("rehire").$type<"yes" | "no" | "undecided">().notNull().default("undecided"),
  surveyRequired: integer("survey_required").notNull().default(0),
  survey: jsonb("survey").$type<ExitSurvey>(),
  surveyAt: timestamp("survey_at", { withTimezone: true }),
  /** Status to go back to if the exit is cancelled. */
  priorStatus: text("prior_status").notNull().default("active"),
  fnfStatus: text("fnf_status").$type<"pending" | "settled">().notNull().default("pending"),
  fnfSettledOn: date("fnf_settled_on"),
  fnfNote: text("fnf_note"),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  closedById: integer("closed_by_id").references(() => employees.id),
  closeNote: text("close_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("exits_employee").on(t.employeeId), index("exits_status").on(t.status)]);

/** Reusable exit checklist: copied onto every accepted exit. */
export const exitTaskTemplates = pgTable("exit_task_templates", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  /** Who does it: the employee, their manager, or HR. */
  owner: text("owner").$type<"employee" | "manager" | "hr">().notNull(),
  /** Due this many days before the last working day (0 = on the day). */
  daysBefore: integer("days_before").notNull().default(0),
  sort: integer("sort").notNull().default(0),
  active: integer("active").notNull().default(1),
});

export const exitTasks = pgTable("exit_tasks", {
  id: serial("id").primaryKey(),
  exitId: integer("exit_id").notNull().references(() => exits.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  owner: text("owner").$type<"employee" | "manager" | "hr">().notNull(),
  /** A person, or null for anyone in HR. */
  assigneeId: integer("assignee_id").references(() => employees.id),
  dueDate: date("due_date").notNull(),
  status: text("status").$type<"not_started" | "in_progress" | "done">().notNull().default("not_started"),
  note: text("note"),
  completedById: integer("completed_by_id").references(() => employees.id),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  sort: integer("sort").notNull().default(0),
}, (t) => [index("exit_tasks_exit").on(t.exitId)]);

/* ─────────────── Notifications and activity ─────────────── */

/** Information-only messages (Inbox → Notifications and the bell). `ref` ties them to a record, e.g. "exit:12". */
export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  recipientId: integer("recipient_id").notNull().references(() => employees.id),
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  ref: text("ref"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("notifications_recipient").on(t.recipientId, t.createdAt), index("notifications_ref").on(t.ref)]);

/** Comments and steps on any request, shown as its activity log. `ref` like "leave:5", "attreq:3", "exit:2". */
export const activity = pgTable("activity", {
  id: serial("id").primaryKey(),
  ref: text("ref").notNull(),
  actorId: integer("actor_id").references(() => employees.id),
  actorLabel: text("actor_label").notNull(),
  action: text("action").notNull(),
  note: text("note"),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("activity_ref").on(t.ref, t.at)]);

export type Exit = typeof exits.$inferSelect;
export type ExitTask = typeof exitTasks.$inferSelect;

/* ─────────────── Onboarding (Org > Onboarding) ─────────────── */

export type CandidateDoc = { name: string; required: boolean; fileId?: number; fileName?: string; uploadedAt?: string; status: "pending" | "uploaded" | "verified" | "rejected"; note?: string };
export type Offer = { ctc: string; joiningDate: string; letter: string };
export type Bgv = { status: "not_started" | "in_progress" | "clear" | "discrepancy"; agency?: string; note?: string; updatedAt?: string; by?: string };

/**
 * Preboarding: a picked candidate, before they are an employee. The same record becomes the employee
 * ("Add as employee"), so nobody types the details twice. `token` opens their candidate portal.
 */
export const candidates = pgTable("candidates", {
  id: serial("id").primaryKey(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull().default(""),
  email: text("email").notNull(),
  phone: text("phone"),
  gender: text("gender"),
  designation: text("designation"),
  departmentId: integer("department_id").references(() => departments.id),
  locationId: integer("location_id").references(() => locations.id),
  managerId: integer("manager_id").references(() => employees.id),
  employmentType: employmentTypeEnum("employment_type").notNull().default("full_time"),
  joiningDate: date("joining_date"),
  stage: text("stage").$type<"preboarding" | "offer_released" | "offer_accepted" | "offer_declined" | "hired" | "archived">().notNull().default("preboarding"),
  offer: jsonb("offer").$type<Offer>(),
  offerReleasedAt: timestamp("offer_released_at", { withTimezone: true }),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
  responseNote: text("response_note"),
  docs: jsonb("docs").$type<CandidateDoc[]>().notNull().default([]),
  token: text("token").notNull().unique(),
  employeeId: integer("employee_id").references(() => employees.id),
  archiveReason: text("archive_reason"),
  ownerId: integer("owner_id").references(() => employees.id),
  /** Set when the candidate came from Hire (moved to Preboarding from a job's pipeline). */
  jobId: integer("job_id"),
  applicationId: integer("application_id"),
  /** Background verification (Org > Onboarding > Background Verification). */
  bgv: jsonb("bgv").$type<Bgv>(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("candidates_stage").on(t.stage)]);

export const onboardingTaskTemplates = pgTable("onboarding_task_templates", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  owner: text("owner").$type<"employee" | "manager" | "hr">().notNull(),
  /** When it is due: days before joining, on the joining day, or days after. */
  stage: text("stage").$type<"before_joining" | "joining_day" | "after_joining">().notNull(),
  days: integer("days").notNull().default(0),
  kind: text("kind").$type<"general" | "document">().notNull().default("general"),
  sort: integer("sort").notNull().default(0),
  active: integer("active").notNull().default(1),
});

export const onboardingTasks = pgTable("onboarding_tasks", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employees.id),
  title: text("title").notNull(),
  description: text("description"),
  owner: text("owner").$type<"employee" | "manager" | "hr">().notNull(),
  assigneeId: integer("assignee_id").references(() => employees.id),
  dueDate: date("due_date").notNull(),
  kind: text("kind").$type<"general" | "document">().notNull().default("general"),
  fileId: integer("file_id").references(() => files.id),
  status: text("status").$type<"not_started" | "in_progress" | "done">().notNull().default("not_started"),
  note: text("note"),
  completedById: integer("completed_by_id").references(() => employees.id),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  sort: integer("sort").notNull().default(0),
}, (t) => [index("onboarding_tasks_employee").on(t.employeeId)]);

export type Candidate = typeof candidates.$inferSelect;
export type OnboardingTask = typeof onboardingTasks.$inferSelect;

/* ─────────────── Hire (Keka Hire: requisition → job → application → preboarding) ─────────────── */

/** Approved headcount. A manager raises it, HR approves, "Start hiring" opens a job. */
export const requisitions = pgTable("requisitions", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  departmentId: integer("department_id").references(() => departments.id),
  locationId: integer("location_id").references(() => locations.id),
  employmentType: employmentTypeEnum("employment_type").notNull().default("full_time"),
  openings: integer("openings").notNull().default(1),
  budgetMin: integer("budget_min"),
  budgetMax: integer("budget_max"),
  dueDate: date("due_date").notNull(),
  kind: text("kind").$type<"new" | "backfill">().notNull().default("new"),
  replacingId: integer("replacing_id").references(() => employees.id),
  justification: text("justification"),
  hiringManagerId: integer("hiring_manager_id").references(() => employees.id),
  requestedById: integer("requested_by_id").notNull().references(() => employees.id),
  status: text("status").$type<"pending" | "approved" | "rejected" | "filled" | "closed">().notNull().default("pending"),
  decidedById: integer("decided_by_id").references(() => employees.id),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNote: text("decision_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("requisitions_status").on(t.status)]);

/** A job opening with its own hiring flow (stages), team and publish options. */
export const jobs = pgTable("jobs", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
  requisitionId: integer("requisition_id").references(() => requisitions.id),
  departmentId: integer("department_id").references(() => departments.id),
  locationId: integer("location_id").references(() => locations.id),
  employmentType: employmentTypeEnum("employment_type").notNull().default("full_time"),
  openings: integer("openings").notNull().default(1),
  targetDate: date("target_date"),
  experience: text("experience"),
  salaryRange: text("salary_range"),
  description: text("description").notNull().default(""),
  /** Stages between Sourced-in and Preboarding; Preboarding, Hired and Archived are fixed. */
  stages: jsonb("stages").$type<string[]>().notNull(),
  scorecard: jsonb("scorecard").$type<string[]>().notNull().default([]),
  hiringManagerId: integer("hiring_manager_id").references(() => employees.id),
  recruiterId: integer("recruiter_id").references(() => employees.id),
  team: jsonb("team").$type<number[]>().notNull().default([]),
  visibility: text("visibility").$type<"online" | "offline" | "confidential">().notNull().default("offline"),
  internal: integer("internal").notNull().default(1),
  priority: integer("priority").notNull().default(0),
  status: text("status").$type<"open" | "on_hold" | "closed" | "filled">().notNull().default("open"),
  createdById: integer("created_by_id").references(() => employees.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("jobs_status").on(t.status)]);

/** One person in one job's pipeline. Archived keeps a reason; Talent Pool keeps them for later jobs. */
export const applications = pgTable("applications", {
  id: serial("id").primaryKey(),
  jobId: integer("job_id").notNull().references(() => jobs.id),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull().default(""),
  email: text("email").notNull(),
  phone: text("phone"),
  currentCompany: text("current_company"),
  currentTitle: text("current_title"),
  experienceYears: text("experience_years"),
  currentCtc: text("current_ctc"),
  expectedCtc: text("expected_ctc"),
  noticeDays: integer("notice_days"),
  linkedin: text("linkedin"),
  resumeFileId: integer("resume_file_id").references(() => files.id),
  source: text("source").notNull().default("Added by recruiter"),
  referredById: integer("referred_by_id").references(() => employees.id),
  stage: text("stage").notNull(),
  stageAt: timestamp("stage_at", { withTimezone: true }).defaultNow().notNull(),
  archiveReason: text("archive_reason"),
  talentPool: integer("talent_pool").notNull().default(0),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  consentAt: timestamp("consent_at", { withTimezone: true }),
  candidateId: integer("candidate_id").references(() => candidates.id),
  hiredAt: timestamp("hired_at", { withTimezone: true }),
  ownerId: integer("owner_id").references(() => employees.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("applications_job").on(t.jobId, t.stage), index("applications_email").on(t.email)]);

export const interviews = pgTable("interviews", {
  id: serial("id").primaryKey(),
  applicationId: integer("application_id").notNull().references(() => applications.id),
  stage: text("stage").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  minutes: integer("minutes").notNull().default(45),
  mode: text("mode").$type<"video" | "in_person" | "phone">().notNull().default("video"),
  where: text("where_at"),
  interviewerIds: jsonb("interviewer_ids").$type<number[]>().notNull(),
  status: text("status").$type<"scheduled" | "done" | "cancelled" | "no_show">().notNull().default("scheduled"),
  createdById: integer("created_by_id").notNull().references(() => employees.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("interviews_app").on(t.applicationId), index("interviews_at").on(t.startsAt)]);

/** An interviewer's scorecard: 1–5 per criterion and an overall recommendation. */
export const scorecards = pgTable("scorecards", {
  id: serial("id").primaryKey(),
  interviewId: integer("interview_id").notNull().references(() => interviews.id),
  applicationId: integer("application_id").notNull().references(() => applications.id),
  interviewerId: integer("interviewer_id").notNull().references(() => employees.id),
  ratings: jsonb("ratings").$type<Record<string, number>>().notNull().default({}),
  recommendation: text("recommendation").$type<"strong_yes" | "yes" | "no" | "strong_no">().notNull(),
  notes: text("notes"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("scorecards_one").on(t.interviewId, t.interviewerId)]);

export type Requisition = typeof requisitions.$inferSelect;
export type Job = typeof jobs.$inferSelect;
export type Application = typeof applications.$inferSelect;
export type Interview = typeof interviews.$inferSelect;
export type Scorecard = typeof scorecards.$inferSelect;
