import "server-only";
import { cache } from "react";
import { backendData, BackendError } from "./backend";
import type * as T from "./types";

export type CoreState = {
  employees: (T.Employee & { kekaEmployeeId: string })[];
  departments: T.Department[];
  locations: T.Location[];
  holidays: T.Holiday[];
  settings: Record<string, unknown>;
};

export type TimeLeaveState = {
  attendanceDays: T.AttendanceDay[];
  attendanceRequests: T.AttendanceRequest[];
  timePolicies: T.TimePolicy[];
  leaveTypes: T.LeaveType[];
  leavePlans: T.LeavePlan[];
  leavePlanTypes: T.LeavePlanType[];
  leaveRequests: T.LeaveRequest[];
  leaveCredits: T.LeaveCredit[];
  leaveYearEnd: Array<{
    id: string;
    planId: string | null;
    employeeId: string;
    leaveTypeId: string;
    year: number;
    closing: string;
    carried: string;
    encashed: string;
    lapsed: string;
    processedById: string | null;
    processedAt: Date;
  }>;
};

export type InboxState = {
  inboxItems: T.InboxItem[];
  notifications: Array<{ id: string; recipientId: string; title: string; body: string | null; link: string | null; ref: string | null; readAt: Date | null; createdAt: Date }>;
  activity: Array<{ id: string; ref: string; actorId: string | null; actorLabel: string; action: string; note: string | null; at: Date }>;
};

export type ContentState = {
  quickLinks: Array<{ id: string; title: string; kind: "link" | "form" | "file"; url: string | null; fileId: string | null; sort: number; active: number; createdAt: Date }>;
  posts: Array<{
    id: string;
    kind: T.PostKind;
    authorId: string;
    authorName: string;
    departmentId: string | null;
    body: string;
    payload: T.PostPayload;
    expiresOn: string | null;
    createdAt: Date;
    deletedAt: Date | null;
    likes: string[];
    votes: Array<{ employeeId: string; option: number }>;
    comments: Array<{ id: string; postId: string; authorId: string; authorName: string; body: string; createdAt: Date }>;
  }>;
  documents: Array<{
    id: string;
    title: string;
    category: string;
    description: string | null;
    fileId: string;
    requiresAck: number;
    active: number;
    acks: Array<{ documentId: string; employeeId: string; at: Date }>;
    createdAt: Date;
    updatedAt: Date;
  }>;
  formResponses: Array<{
    id: string;
    form: "feedback" | "finance";
    employeeId: string | null;
    data: Record<string, string>;
    fileId: string | null;
    status: "new" | "resolved";
    reply: string | null;
    resolvedById: string | null;
    resolvedAt: Date | null;
    createdAt: Date;
  }>;
};

export type LifecycleState = {
  exits: T.Exit[];
  exitTaskTemplates: Array<{ id: string; title: string; description: string | null; owner: "employee" | "manager" | "hr"; daysBefore: number; sort: number; active: number }>;
  exitTasks: T.ExitTask[];
  candidates: T.Candidate[];
  onboardingTaskTemplates: Array<{ id: string; title: string; description: string | null; owner: "employee" | "manager" | "hr"; stage: "before_joining" | "joining_day" | "after_joining"; days: number; kind: "general" | "document"; sort: number; active: number }>;
  onboardingTasks: T.OnboardingTask[];
  requisitions: T.Requisition[];
  jobs: T.Job[];
  applications: T.Application[];
  interviews: T.Interview[];
  scorecards: T.Scorecard[];
};

type AnyRec = Record<string, any>;

const asDate = (v: unknown): Date => (v instanceof Date ? v : v ? new Date(String(v)) : new Date(0));
const asOptDate = (v: unknown): Date | null => (v ? (v instanceof Date ? v : new Date(String(v))) : null);
const bit = (v: unknown, fallback = 0): number => (v === undefined ? fallback : v ? 1 : 0);

async function safeList<R>(path: string): Promise<R[]> {
  try {
    return await backendData<R[]>(path);
  } catch (err) {
    if (err instanceof BackendError && err.status === 403) return [];
    throw err;
  }
}

export const getCoreState = cache(async (): Promise<CoreState> => {
  const [empRows, lookups, holRows, settings] = await Promise.all([
    backendData<AnyRec[]>("/api/hrms/employees?limit=5000"),
    backendData<{ departments: AnyRec[]; locations: AnyRec[] }>("/api/hrms/lookups"),
    backendData<AnyRec[]>("/api/hrms/time/holidays"),
    backendData<Record<string, unknown>>("/api/hrms/settings"),
  ]);

  const departments: T.Department[] = (lookups.departments ?? []).map((d) => ({
    id: d.externalId,
    name: d.name,
    parentId: d.parentId ?? null,
    createdAt: asDate(d.createdAt),
  }));
  const locations: T.Location[] = (lookups.locations ?? []).map((l) => ({
    id: l.externalId,
    name: l.name,
    city: l.city ?? null,
    createdAt: asDate(l.createdAt),
  }));

  const deptByName = new Map(departments.map((d) => [d.name.toLowerCase(), d.id]));
  const locByName = new Map(locations.map((l) => [l.name.toLowerCase(), l.id]));

  const employees = (empRows ?? []).map((e): T.Employee & { kekaEmployeeId: string } => {
    const status: T.EmpStatus = e.hrmsStatus ?? (e.employmentStatus === 1 ? "exited" : e.inProbation ? "probation" : "active");
    return {
      id: e.kekaEmployeeId,
      kekaEmployeeId: e.kekaEmployeeId,
      code: e.employeeNumber,
      firstName: e.firstName,
      lastName: e.lastName ?? "",
      displayName: e.displayName,
      email: e.email ?? null,
      personalEmail: e.personalEmail ?? null,
      phone: e.mobilePhone ?? null,
      designation: e.designation ?? null,
      departmentId: e.department ? (deptByName.get(String(e.department).toLowerCase()) ?? null) : null,
      locationId: e.location ? (locByName.get(String(e.location).toLowerCase()) ?? null) : null,
      managerId: e.reportsTo?.id ?? null,
      role: (e.role as T.Role) ?? "employee",
      status,
      employmentType: (e.employmentType as T.EmploymentType) ?? "full_time",
      dateOfJoining: e.joiningDate ?? null,
      dateOfBirth: e.dateOfBirth ?? null,
      exitDate: e.exitDate ?? null,
      gender: e.gender ?? null,
      timePolicyId: e.timePolicyId ?? null,
      leavePlanId: e.leavePlanId ?? null,
      biometricId: e.cosecUserId ?? null,
      meta: (e.meta as Record<string, unknown>) ?? {},
      createdAt: asDate(e.createdAt),
      updatedAt: asDate(e.updatedAt),
    };
  });

  const holidays: T.Holiday[] = (holRows ?? []).map((h) => ({
    id: h.externalId,
    date: h.date,
    name: h.name,
    createdAt: asDate(h.createdAt),
  }));

  return { employees, departments, locations, holidays, settings: settings ?? {} };
});

export const getTimeLeaveState = cache(async (): Promise<TimeLeaveState> => {
  const [attRows, attReqs, polRows, ltRows, planRows, lrRows, creditRows, yeRows] = await Promise.all([
    backendData<AnyRec[]>("/api/hrms/attendance?limit=10000"),
    backendData<AnyRec[]>("/api/hrms/attendance/requests?limit=1000"),
    backendData<AnyRec[]>("/api/hrms/time/policies"),
    backendData<AnyRec[]>("/api/hrms/leave/types?includeInactive=true"),
    backendData<AnyRec[]>("/api/hrms/leave/plans"),
    backendData<AnyRec[]>("/api/hrms/leave/requests?limit=2000"),
    backendData<AnyRec[]>("/api/hrms/leave/credits?limit=1000"),
    backendData<AnyRec[]>("/api/hrms/leave/year-end"),
  ]);

  const leavePlanTypes: T.LeavePlanType[] = [];
  const leavePlans: T.LeavePlan[] = (planRows ?? []).map((p) => {
    for (const r of p.types ?? []) {
      leavePlanTypes.push({
        id: `${p.externalId}:${r.leaveTypeId}`,
        planId: p.externalId,
        leaveTypeId: r.leaveTypeId,
        configured: bit(r.configured, 1),
        accrual: r.accrual ?? "annual_fixed",
        quota: String(r.quota ?? "0"),
        deductsAbsence: bit(r.deductsAbsence),
        sandwich: bit(r.sandwich, 1),
        allowHalfDay: bit(r.allowHalfDay, 1),
        allowNegative: bit(r.allowNegative),
        requiresApproval: bit(r.requiresApproval, 1),
        yearEnd: r.yearEnd ?? "reset",
        yearEndCap: r.yearEndCap != null ? String(r.yearEndCap) : null,
      });
    }
    return {
      id: p.externalId,
      name: p.name,
      description: p.description ?? null,
      isDefault: bit(p.isDefault),
      createdAt: asDate(p.createdAt),
    };
  });

  return {
    attendanceDays: (attRows ?? []).map((d) => ({
      id: d.externalId ?? `${d.kekaEmployeeId}:${d.date}`,
      employeeId: d.kekaEmployeeId,
      date: d.date,
      firstIn: d.firstIn ?? null,
      lastOut: d.lastOut ?? null,
      punches: Array.isArray(d.punches) ? d.punches : [],
      remark: d.remark ?? null,
      note: d.note ?? null,
      source: d.source ?? "manual",
      locked: bit(d.locked),
      updatedById: d.updatedById ?? null,
      updatedAt: asDate(d.updatedAt),
    })),
    attendanceRequests: (attReqs ?? []).map((r) => ({
      id: r.externalId,
      employeeId: r.kekaEmployeeId,
      kind: r.kind,
      fromDate: r.fromDate,
      toDate: r.toDate,
      payload: r.payload ?? {},
      reason: r.reason,
      status: r.status,
      createdAt: asDate(r.createdAt),
      decidedById: r.decidedBy ?? null,
      decidedAt: asOptDate(r.decidedAt),
      decisionNote: r.decisionNote ?? null,
    })),
    timePolicies: (polRows ?? []).map((p) => ({
      id: p.externalId,
      name: p.name,
      description: p.description ?? null,
      config: p.config ?? {},
      isDefault: bit(p.isDefault),
      createdAt: asDate(p.createdAt),
      updatedAt: asDate(p.updatedAt),
    })),
    leaveTypes: (ltRows ?? []).map((t) => ({
      id: t.externalId,
      code: t.identifier,
      name: t.name,
      paid: bit(t.isPaid, 1),
      kind: t.kind ?? "regular",
      accrual: t.accrual ?? "annual_fixed",
      quota: String(t.quota ?? "0"),
      deductsAbsence: bit(t.deductsAbsence),
      sandwich: bit(t.sandwich, 1),
      allowHalfDay: bit(t.allowHalfDay, 1),
      allowNegative: bit(t.allowNegative),
      requiresApproval: bit(t.requiresApproval, 1),
      policy: t.policy ?? null,
      sort: Number(t.sort ?? 0),
      active: bit(t.isActive, 1),
    })),
    leavePlans,
    leavePlanTypes,
    leaveRequests: (lrRows ?? []).map((r) => ({
      id: r.externalId,
      employeeId: r.kekaEmployeeId,
      leaveTypeId: r.leaveTypeId,
      fromDate: r.fromDate,
      fromSession: r.fromSessionLabel ?? (r.fromSession === 1 ? "Second Half" : "First Half"),
      toDate: r.toDate,
      toSession: r.toSessionLabel ?? (r.toSession === 0 ? "First Half" : "Second Half"),
      days: String(r.numberOfDays ?? 0),
      dates: Array.isArray(r.dates) ? r.dates : [],
      note: r.note ?? null,
      status: r.status,
      createdById: r.createdById ?? null,
      createdAt: asDate(r.createdAt),
      decidedById: r.decidedById ?? null,
      decidedAt: asOptDate(r.decidedAt),
      decisionNote: r.decisionNote ?? null,
      cancelledById: r.cancelledById ?? null,
      cancelledAt: asOptDate(r.cancelledAt),
      cancelNote: r.cancelNote ?? null,
      legacyId: r.legacyId ?? null,
    })),
    leaveCredits: (creditRows ?? []).map((c) => ({
      id: c.externalId,
      employeeId: c.kekaEmployeeId,
      leaveTypeId: c.leaveTypeId,
      days: String(c.days ?? 0),
      effectiveOn: c.effectiveOn,
      expiresOn: c.expiresOn ?? null,
      reason: c.reason,
      source: c.source ?? "manual",
      createdById: c.createdBy ?? null,
      createdAt: asDate(c.createdAt),
    })),
    leaveYearEnd: (yeRows ?? []).map((y) => ({
      id: String(y._id ?? `${y.kekaEmployeeId}:${y.leaveTypeId}:${y.year}`),
      planId: y.planId ?? null,
      employeeId: y.kekaEmployeeId,
      leaveTypeId: y.leaveTypeId,
      year: y.year,
      closing: String(y.closing ?? 0),
      carried: String(y.carried ?? 0),
      encashed: String(y.encashed ?? 0),
      lapsed: String(y.lapsed ?? 0),
      processedById: y.processedBy ?? null,
      processedAt: asDate(y.processedAt),
    })),
  };
});

export const getInboxState = cache(async (): Promise<InboxState> => {
  const [items, notifs, acts] = await Promise.all([
    backendData<AnyRec[]>("/api/hrms/inbox?status=all"),
    backendData<AnyRec[]>("/api/hrms/notifications"),
    backendData<AnyRec[]>("/api/hrms/activity"),
  ]);
  return {
    inboxItems: (items ?? []).map((i) => ({
      id: i.externalId,
      kind: i.kind,
      title: i.title,
      body: i.body ?? null,
      assigneeId: i.assigneeId ?? null,
      assigneeRole: i.assigneeRole ?? null,
      subjectId: i.subjectId ?? null,
      link: i.link ?? null,
      status: i.status,
      dedupeKey: i.dedupeKey ?? null,
      createdAt: asDate(i.createdAt),
      closedAt: asOptDate(i.closedAt),
      closedById: i.closedBy ?? null,
      closeNote: i.closeNote ?? null,
    })),
    notifications: (notifs ?? []).map((n) => ({
      id: n.externalId,
      recipientId: n.recipientId,
      title: n.title,
      body: n.body ?? null,
      link: n.link ?? null,
      ref: n.ref ?? null,
      readAt: asOptDate(n.readAt),
      createdAt: asDate(n.createdAt),
    })),
    activity: (acts ?? []).map((a) => ({
      id: a.externalId ?? String(a._id),
      ref: a.ref,
      actorId: a.actorId ?? null,
      actorLabel: a.actorLabel,
      action: a.action,
      note: a.note ?? null,
      at: asDate(a.at),
    })),
  };
});

export const getContentState = cache(async (): Promise<ContentState> => {
  const [qls, posts, docs, forms, core] = await Promise.all([
    backendData<AnyRec[]>("/api/hrms/content/quick-links?includeInactive=true"),
    backendData<AnyRec[]>("/api/hrms/content/posts?includeInactive=true"),
    backendData<AnyRec[]>("/api/hrms/content/documents?includeInactive=true"),
    safeList<AnyRec>("/api/hrms/forms"),
    getCoreState(),
  ]);
  const deptByName = new Map(core.departments.map((d) => [d.name.toLowerCase(), d.id]));

  return {
    quickLinks: (qls ?? []).map((q) => ({
      id: q.externalId,
      title: q.title,
      kind: q.kind,
      url: q.url ?? null,
      fileId: q.file?.fileId ?? null,
      sort: Number(q.sort ?? 0),
      active: bit(q.active, 1),
      createdAt: asDate(q.createdAt),
    })),
    posts: (posts ?? []).map((p) => ({
      id: p.externalId,
      kind: p.kind,
      authorId: p.authorId,
      authorName: p.authorName,
      departmentId: p.department ? (deptByName.get(String(p.department).toLowerCase()) ?? null) : null,
      body: p.body,
      payload: p.payload ?? {},
      expiresOn: p.expiresOn ?? null,
      createdAt: asDate(p.createdAt),
      deletedAt: asOptDate(p.deletedAt),
      likes: Array.isArray(p.likes) ? p.likes.map(String) : [],
      votes: (p.votes ?? []).map((v: AnyRec) => ({ employeeId: String(v.userId), option: Number(v.option) })),
      comments: (p.comments ?? []).map((c: AnyRec) => ({
        id: String(c.id),
        postId: p.externalId,
        authorId: String(c.authorId),
        authorName: c.authorName,
        body: c.body,
        createdAt: asDate(c.at),
      })),
    })),
    documents: (docs ?? []).map((d) => ({
      id: d.externalId,
      title: d.title,
      category: d.category ?? "Policies",
      description: d.description ?? null,
      fileId: d.file?.fileId ?? d.externalId,
      requiresAck: bit(d.requiresAck),
      active: bit(d.active, 1),
      acks: (d.acks ?? []).map((a: AnyRec) => ({
        documentId: d.externalId,
        employeeId: String(a.employeeId),
        at: asDate(a.at),
      })),
      createdAt: asDate(d.createdAt),
      updatedAt: asDate(d.updatedAt),
    })),
    formResponses: (forms ?? []).map((f) => ({
      id: f.externalId,
      form: f.form,
      employeeId: f.employeeId ?? null,
      data: f.data ?? {},
      fileId: f.file?.fileId ?? null,
      status: f.status ?? "new",
      reply: f.reply ?? null,
      resolvedById: f.resolvedBy ?? null,
      resolvedAt: asOptDate(f.resolvedAt),
      createdAt: asDate(f.createdAt),
    })),
  };
});

export const getLifecycleState = cache(async (): Promise<LifecycleState> => {
  const [exits, exitTpls, exitTasks, cands, onbTpls, onbTasks, reqs, jobs, apps, ivs, cards, core] = await Promise.all([
    backendData<AnyRec[]>("/api/hrms/exits"),
    backendData<AnyRec[]>("/api/hrms/exits/templates?includeInactive=true"),
    backendData<AnyRec[]>("/api/hrms/exits/tasks"),
    safeList<AnyRec>("/api/hrms/onboarding/candidates"),
    backendData<AnyRec[]>("/api/hrms/onboarding/templates?includeInactive=true"),
    backendData<AnyRec[]>("/api/hrms/onboarding/tasks"),
    backendData<AnyRec[]>("/api/hrms/hire/requisitions"),
    backendData<AnyRec[]>("/api/hrms/hire/jobs"),
    backendData<AnyRec[]>("/api/hrms/hire/applications"),
    backendData<AnyRec[]>("/api/hrms/hire/interviews"),
    backendData<AnyRec[]>("/api/hrms/hire/scorecards"),
    getCoreState(),
  ]);
  const deptByName = new Map(core.departments.map((d) => [d.name.toLowerCase(), d.id]));
  const locByName = new Map(core.locations.map((l) => [l.name.toLowerCase(), l.id]));
  const resolveDept = (name?: string | null) => (name ? (deptByName.get(String(name).toLowerCase()) ?? null) : null);
  const resolveLoc = (name?: string | null) => (name ? (locByName.get(String(name).toLowerCase()) ?? null) : null);

  return {
    exits: (exits ?? []).map((x) => ({
      id: x.externalId,
      employeeId: x.kekaEmployeeId,
      type: x.type,
      status: x.status,
      requestedById: x.requestedBy ?? null,
      reason: x.reason,
      comment: x.comment ?? null,
      noticeDate: x.noticeDate,
      noticeDays: Number(x.noticeDays ?? 0),
      policyLwd: x.policyLwd,
      preferredLwd: x.preferredLwd ?? null,
      lastWorkingDay: x.lastWorkingDay,
      reviewers: Array.isArray(x.reviewers) ? x.reviewers : [],
      reviewNote: x.reviewNote ?? null,
      reviewedById: x.reviewedBy ?? null,
      reviewedAt: asOptDate(x.reviewedAt),
      rehire: x.rehire ?? "undecided",
      surveyRequired: bit(x.surveyRequired),
      survey: x.survey ?? null,
      surveyAt: asOptDate(x.surveyAt),
      priorStatus: x.priorStatus ?? "active",
      fnfStatus: x.fnfStatus ?? "pending",
      fnfSettledOn: x.fnfSettledOn ?? null,
      fnfNote: x.fnfNote ?? null,
      closedAt: asOptDate(x.closedAt),
      closedById: x.closedBy ?? null,
      closeNote: x.closeNote ?? null,
      createdAt: asDate(x.createdAt),
    })),
    exitTaskTemplates: (exitTpls ?? []).map((t) => ({
      id: t.externalId,
      title: t.title,
      description: t.description ?? null,
      owner: t.owner,
      daysBefore: Number(t.daysBefore ?? 0),
      sort: Number(t.sort ?? 0),
      active: bit(t.active, 1),
    })),
    exitTasks: (exitTasks ?? []).map((t) => ({
      id: t.externalId,
      exitId: t.exitId,
      title: t.title,
      description: t.description ?? null,
      owner: t.owner,
      assigneeId: t.assigneeId ?? null,
      dueDate: t.dueDate,
      status: t.status,
      note: t.note ?? null,
      completedById: t.completedBy ?? null,
      completedAt: asOptDate(t.completedAt),
      sort: Number(t.sort ?? 0),
    })),
    candidates: (cands ?? []).map((c) => ({
      id: c.externalId,
      firstName: c.firstName,
      lastName: c.lastName ?? "",
      email: c.email,
      phone: c.phone ?? null,
      gender: c.gender ?? null,
      designation: c.designation ?? null,
      departmentId: resolveDept(c.department),
      locationId: resolveLoc(c.location),
      managerId: c.managerId ?? null,
      employmentType: c.employmentType ?? "full_time",
      joiningDate: c.joiningDate ?? null,
      stage: c.stage,
      offer: c.offer ?? null,
      offerReleasedAt: asOptDate(c.offerReleasedAt),
      respondedAt: asOptDate(c.respondedAt),
      responseNote: c.responseNote ?? null,
      docs: (c.docs ?? []).map((d: AnyRec) => ({
        name: d.name,
        required: Boolean(d.required),
        fileId: d.file?.fileId,
        fileName: d.file?.fileName,
        uploadedAt: d.uploadedAt,
        status: d.status ?? "pending",
        note: d.note,
      })),
      token: c.token,
      employeeId: c.employeeId ?? null,
      archiveReason: c.archiveReason ?? null,
      ownerId: c.ownerId ?? null,
      jobId: c.jobId ?? null,
      applicationId: c.applicationId ?? null,
      bgv: c.bgv ?? null,
      createdAt: asDate(c.createdAt),
    })),
    onboardingTaskTemplates: (onbTpls ?? []).map((t) => ({
      id: t.externalId,
      title: t.title,
      description: t.description ?? null,
      owner: t.owner,
      stage: t.stage,
      days: Number(t.days ?? 0),
      kind: t.kind ?? "general",
      sort: Number(t.sort ?? 0),
      active: bit(t.active, 1),
    })),
    onboardingTasks: (onbTasks ?? []).map((t) => ({
      id: t.externalId,
      employeeId: t.kekaEmployeeId,
      title: t.title,
      description: t.description ?? null,
      owner: t.owner,
      assigneeId: t.assigneeId ?? null,
      dueDate: t.dueDate,
      kind: t.kind ?? "general",
      fileId: t.file?.fileId ?? null,
      status: t.status,
      note: t.note ?? null,
      completedById: t.completedBy ?? null,
      completedAt: asOptDate(t.completedAt),
      sort: Number(t.sort ?? 0),
    })),
    requisitions: (reqs ?? []).map((r) => ({
      id: r.externalId,
      title: r.title,
      departmentId: resolveDept(r.department),
      locationId: resolveLoc(r.location),
      employmentType: r.employmentType ?? "full_time",
      openings: Number(r.openings ?? 1),
      budgetMin: r.budgetMin ?? null,
      budgetMax: r.budgetMax ?? null,
      dueDate: r.dueDate,
      kind: r.kind ?? "new",
      replacingId: r.replacingId ?? null,
      justification: r.justification ?? null,
      hiringManagerId: r.hiringManagerId ?? null,
      requestedById: String(r.requestedBy ?? ""),
      status: r.status,
      decidedById: r.decidedBy ?? null,
      decidedAt: asOptDate(r.decidedAt),
      decisionNote: r.decisionNote ?? null,
      createdAt: asDate(r.createdAt),
    })),
    jobs: (jobs ?? []).map((j) => ({
      id: j.externalId,
      code: j.code,
      title: j.title,
      requisitionId: j.requisitionId ?? null,
      departmentId: resolveDept(j.department),
      locationId: resolveLoc(j.location),
      employmentType: j.employmentType ?? "full_time",
      openings: Number(j.openings ?? 1),
      targetDate: j.targetDate ?? null,
      experience: j.experience ?? null,
      salaryRange: j.salaryRange ?? null,
      description: j.description ?? "",
      stages: Array.isArray(j.stages) ? j.stages : [],
      scorecard: Array.isArray(j.scorecard) ? j.scorecard : [],
      hiringManagerId: j.hiringManagerId ?? null,
      recruiterId: j.recruiterId ?? null,
      team: Array.isArray(j.team) ? j.team.map(String) : [],
      visibility: j.visibility ?? "offline",
      internal: bit(j.internal, 1),
      priority: bit(j.priority),
      status: j.status ?? "open",
      createdById: j.createdBy ?? null,
      createdAt: asDate(j.createdAt),
    })),
    applications: (apps ?? []).map((a) => ({
      id: a.externalId,
      jobId: a.jobId,
      firstName: a.firstName,
      lastName: a.lastName ?? "",
      email: a.email,
      phone: a.phone ?? null,
      currentCompany: a.currentCompany ?? null,
      currentTitle: a.currentTitle ?? null,
      experienceYears: a.experienceYears ?? null,
      currentCtc: a.currentCtc ?? null,
      expectedCtc: a.expectedCtc ?? null,
      noticeDays: a.noticeDays ?? null,
      linkedin: a.linkedin ?? null,
      resumeFileId: a.resume?.fileId ?? null,
      source: a.source ?? "Added by recruiter",
      referredById: a.referredBy ?? null,
      stage: a.stage,
      stageAt: asDate(a.stageAt),
      archiveReason: a.archiveReason ?? null,
      talentPool: bit(a.talentPool),
      tags: Array.isArray(a.tags) ? a.tags : [],
      consentAt: asOptDate(a.consentAt),
      candidateId: a.candidateId ?? null,
      hiredAt: asOptDate(a.hiredAt),
      ownerId: a.ownerId ?? null,
      createdAt: asDate(a.createdAt),
    })),
    interviews: (ivs ?? []).map((i) => ({
      id: i.externalId,
      applicationId: i.applicationId,
      stage: i.stage,
      startsAt: asDate(i.startsAt),
      minutes: Number(i.minutes ?? 45),
      mode: i.mode ?? "video",
      where: i.where ?? null,
      interviewerIds: Array.isArray(i.interviewerIds) ? i.interviewerIds.map(String) : [],
      status: i.status ?? "scheduled",
      createdById: String(i.createdBy ?? ""),
      createdAt: asDate(i.createdAt),
    })),
    scorecards: (cards ?? []).map((s) => ({
      id: s.externalId,
      interviewId: s.interviewId,
      applicationId: s.applicationId,
      interviewerId: String(s.interviewerId),
      ratings: s.ratings ?? {},
      recommendation: s.recommendation,
      notes: s.notes ?? null,
      submittedAt: asDate(s.submittedAt),
    })),
  };
});

export const getAuditState = cache(async (): Promise<T.AuditEntry[]> => {
  const rows = await backendData<AnyRec[]>("/api/hrms/audit-logs?limit=1000");
  return (rows ?? []).map((a) => ({
    id: a.externalId ?? String(a._id),
    at: asDate(a.at ?? a.createdAt),
    actorId: a.actorId ?? null,
    actorLabel: a.actorLabel ?? "system",
    action: a.action,
    entity: a.entity,
    entityId: a.entityId ?? null,
    summary: a.summary ?? "",
    changes: a.changes ?? null,
  }));
});

export function empMap(emps: T.Employee[]) {
  return new Map(emps.map((e) => [e.id, e]));
}
export function deptMap(depts: T.Department[]) {
  return new Map(depts.map((d) => [d.id, d]));
}
export function locMap(locs: T.Location[]) {
  return new Map(locs.map((l) => [l.id, l]));
}
