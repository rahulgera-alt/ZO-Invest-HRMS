/** Shared domain types — all entity IDs are native MongoDB UUID strings. */

export type Role = "employee" | "hr" | "admin";
export type EmpStatus = "onboarding" | "probation" | "active" | "notice" | "exited";
export type EmploymentType = "full_time" | "intern" | "contract" | "consultant";
export type InboxStatus = "pending" | "done" | "dismissed";
export type AccrualMode = "monthly_upfront" | "annual_fixed" | "credits_only" | "unlimited";
export type AttendanceRequestKind = "regularize" | "wfh" | "on_duty" | "partial_day" | "comp_off" | "remote";
export type LeaveDay = { date: string; portion: number; half: "" | "First Half" | "Second Half"; off: "" | "Weekly off" | "Holiday" };
export type PostKind = "post" | "poll" | "praise" | "announcement";
export type PostPayload = { options?: string[]; closesOn?: string; to?: string[]; badge?: string; title?: string };
export type ExitReviewer = { level: number; who: "manager" | "hr"; assigneeId: string | null; status: "waiting" | "pending" | "accepted" | "skipped"; byId?: string; by?: string; at?: string; note?: string };
export type ExitSurvey = Record<string, string>;
export type CandidateDoc = { name: string; required: boolean; fileId?: string; fileName?: string; uploadedAt?: string; status: "pending" | "uploaded" | "verified" | "rejected"; note?: string };
export type Offer = { ctc: string; joiningDate: string; letter: string };
export type Bgv = { status: "not_started" | "in_progress" | "clear" | "discrepancy"; agency?: string; note?: string; updatedAt?: string; by?: string };

export type Department = { id: string; name: string; parentId: string | null; createdAt: Date };
export type Location = { id: string; name: string; city: string | null; createdAt: Date };

export type Employee = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  displayName: string;
  email: string | null;
  personalEmail: string | null;
  phone: string | null;
  designation: string | null;
  departmentId: string | null;
  locationId: string | null;
  managerId: string | null;
  role: Role;
  status: EmpStatus;
  employmentType: EmploymentType;
  dateOfJoining: string | null;
  dateOfBirth: string | null;
  exitDate: string | null;
  gender: string | null;
  timePolicyId: string | null;
  leavePlanId: string | null;
  biometricId: string | null;
  meta: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
};

export type AuditEntry = {
  id: string;
  at: Date;
  actorId: string | null;
  actorLabel: string;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
  changes: Record<string, { from: unknown; to: unknown }> | null;
};

export type InboxItem = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  assigneeId: string | null;
  assigneeRole: Role | null;
  subjectId: string | null;
  link: string | null;
  status: InboxStatus;
  dedupeKey: string | null;
  createdAt: Date;
  closedAt: Date | null;
  closedById: string | null;
  closeNote: string | null;
};

export type Holiday = { id: string; date: string; name: string; createdAt: Date };

export type AttendanceDay = {
  id: string;
  employeeId: string;
  date: string;
  firstIn: string | null;
  lastOut: string | null;
  punches: [string, "IN" | "OUT", string][];
  remark: string | null;
  note: string | null;
  source: string;
  locked: number;
  updatedById: string | null;
  updatedAt: Date;
};

export type LeaveType = {
  id: string;
  code: string;
  name: string;
  paid: number;
  kind: string;
  accrual: AccrualMode;
  quota: string;
  deductsAbsence: number;
  sandwich: number;
  allowHalfDay: number;
  allowNegative: number;
  requiresApproval: number;
  policy: string | null;
  sort: number;
  active: number;
};

export type LeavePlan = { id: string; name: string; description: string | null; isDefault: number; createdAt: Date };
export type LeavePlanType = {
  id: string;
  planId: string;
  leaveTypeId: string;
  configured: number;
  accrual: AccrualMode;
  quota: string;
  deductsAbsence: number;
  sandwich: number;
  allowHalfDay: number;
  allowNegative: number;
  requiresApproval: number;
  yearEnd: "reset" | "carry" | "encash";
  yearEndCap: string | null;
};

export type LeaveRequest = {
  id: string;
  employeeId: string;
  leaveTypeId: string;
  fromDate: string;
  fromSession: string;
  toDate: string;
  toSession: string;
  days: string;
  dates: LeaveDay[];
  note: string | null;
  status: "recorded" | "pending" | "approved" | "rejected" | "cancelled";
  createdById: string | null;
  createdAt: Date;
  decidedById: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  cancelledById: string | null;
  cancelledAt: Date | null;
  cancelNote: string | null;
  legacyId: string | null;
};

export type LeaveCredit = {
  id: string;
  employeeId: string;
  leaveTypeId: string;
  days: string;
  effectiveOn: string;
  expiresOn: string | null;
  reason: string;
  source: string;
  createdById: string | null;
  createdAt: Date;
};

export type TimePolicy = {
  id: string;
  name: string;
  description: string | null;
  config: Record<string, unknown>;
  isDefault: number;
  createdAt: Date;
  updatedAt: Date;
};

export type AttendanceRequest = {
  id: string;
  employeeId: string;
  kind: AttendanceRequestKind;
  fromDate: string;
  toDate: string;
  payload: Record<string, string | number>;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  createdAt: Date;
  decidedById: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
};

export type Exit = {
  id: string;
  employeeId: string;
  type: "resignation" | "termination";
  status: "under_review" | "in_progress" | "exited" | "retained" | "withdrawn";
  requestedById: string | null;
  reason: string;
  comment: string | null;
  noticeDate: string;
  noticeDays: number;
  policyLwd: string;
  preferredLwd: string | null;
  lastWorkingDay: string;
  reviewers: ExitReviewer[];
  reviewNote: string | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
  rehire: "yes" | "no" | "undecided";
  surveyRequired: number;
  survey: ExitSurvey | null;
  surveyAt: Date | null;
  priorStatus: string;
  fnfStatus: "pending" | "settled";
  fnfSettledOn: string | null;
  fnfNote: string | null;
  closedAt: Date | null;
  closedById: string | null;
  closeNote: string | null;
  createdAt: Date;
};

export type ExitTask = {
  id: string;
  exitId: string;
  title: string;
  description: string | null;
  owner: "employee" | "manager" | "hr";
  assigneeId: string | null;
  dueDate: string;
  status: "not_started" | "in_progress" | "done";
  note: string | null;
  completedById: string | null;
  completedAt: Date | null;
  sort: number;
};

export type Candidate = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  gender: string | null;
  designation: string | null;
  departmentId: string | null;
  locationId: string | null;
  managerId: string | null;
  employmentType: EmploymentType;
  joiningDate: string | null;
  stage: "preboarding" | "offer_released" | "offer_accepted" | "offer_declined" | "hired" | "archived";
  offer: Offer | null;
  offerReleasedAt: Date | null;
  respondedAt: Date | null;
  responseNote: string | null;
  docs: CandidateDoc[];
  token: string;
  employeeId: string | null;
  archiveReason: string | null;
  ownerId: string | null;
  jobId: string | null;
  applicationId: string | null;
  bgv: Bgv | null;
  createdAt: Date;
};

export type OnboardingTask = {
  id: string;
  employeeId: string;
  title: string;
  description: string | null;
  owner: "employee" | "manager" | "hr";
  assigneeId: string | null;
  dueDate: string;
  kind: "general" | "document";
  fileId: string | null;
  status: "not_started" | "in_progress" | "done";
  note: string | null;
  completedById: string | null;
  completedAt: Date | null;
  sort: number;
};

export type Requisition = {
  id: string;
  title: string;
  departmentId: string | null;
  locationId: string | null;
  employmentType: EmploymentType;
  openings: number;
  budgetMin: number | null;
  budgetMax: number | null;
  dueDate: string;
  kind: "new" | "backfill";
  replacingId: string | null;
  justification: string | null;
  hiringManagerId: string | null;
  requestedById: string;
  status: "pending" | "approved" | "rejected" | "filled" | "closed";
  decidedById: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  createdAt: Date;
};

export type Job = {
  id: string;
  code: string;
  title: string;
  requisitionId: string | null;
  departmentId: string | null;
  locationId: string | null;
  employmentType: EmploymentType;
  openings: number;
  targetDate: string | null;
  experience: string | null;
  salaryRange: string | null;
  description: string;
  stages: string[];
  scorecard: string[];
  hiringManagerId: string | null;
  recruiterId: string | null;
  team: string[];
  visibility: "online" | "offline" | "confidential";
  internal: number;
  priority: number;
  status: "open" | "on_hold" | "closed" | "filled";
  createdById: string | null;
  createdAt: Date;
};

export type Application = {
  id: string;
  jobId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  currentCompany: string | null;
  currentTitle: string | null;
  experienceYears: string | null;
  currentCtc: string | null;
  expectedCtc: string | null;
  noticeDays: number | null;
  linkedin: string | null;
  resumeFileId: string | null;
  source: string;
  referredById: string | null;
  stage: string;
  stageAt: Date;
  archiveReason: string | null;
  talentPool: number;
  tags: string[];
  consentAt: Date | null;
  candidateId: string | null;
  hiredAt: Date | null;
  ownerId: string | null;
  createdAt: Date;
};

export type Interview = {
  id: string;
  applicationId: string;
  stage: string;
  startsAt: Date;
  minutes: number;
  mode: "video" | "in_person" | "phone";
  where: string | null;
  interviewerIds: string[];
  status: "scheduled" | "done" | "cancelled" | "no_show";
  createdById: string;
  createdAt: Date;
};

export type Scorecard = {
  id: string;
  interviewId: string;
  applicationId: string;
  interviewerId: string;
  ratings: Record<string, number>;
  recommendation: "strong_yes" | "yes" | "no" | "strong_no";
  notes: string | null;
  submittedAt: Date;
};
