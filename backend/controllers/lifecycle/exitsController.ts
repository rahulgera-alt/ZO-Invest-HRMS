import { z } from "zod";
import { AuditLog } from "../../models/AuditLog";
import type { IEmployee } from "../../models/Employee";
import { ExitRecord, ExitTask, ExitTaskTemplate, type IExit } from "../../models/Exits";
import { FnFSettlement } from "../../models/Payroll";
import { Setting } from "../../models/Settings";
import { closeInboxByDedupe, hrEmployeeIds, logActivity, notifyUsers, upsertInboxItem } from "../../services/notifyService";
import { notifyZoAlumExit } from "../../services/zoAlumWebhook";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { addDays, todayIST } from "../../utils/dates";
import { findEmployee, getViewerEmployeeKey, getVisibleEmployeeKeys, isAdminOrHr } from "../../utils/identity";

const DEFAULT_EXIT_SETTINGS = {
  allowResign: true,
  allowWithdraw: true,
  allowEarlyLwd: true,
  showStatus: true,
  review: "approval",
  approvers: ["manager", "hr"],
  terminationApproval: true,
  resignationReasons: ["Better opportunity", "Higher studies", "Personal reasons", "Relocation", "Health reasons", "Career change", "Compensation", "Work environment", "Other"],
  terminationReasons: ["Absconding", "Performance", "Misconduct", "Medical condition", "Death", "Redundancy", "End of contract", "Other"],
  noticeDays: { full_time: 30, intern: 15, contract: 15, consultant: 15 },
  countNoticeDay: true,
  lwdOnOff: "before",
  surveyDefault: true,
};

async function getExitSettingsObj() {
  const row = await Setting.findOne({ key: "exits" }).lean();
  return { ...DEFAULT_EXIT_SETTINGS, ...((row?.value as object) ?? {}) };
}

export async function spawnExitTasks(exit: IExit, empManagerId?: string) {
  const existing = await ExitTask.countDocuments({ exitId: exit.externalId });
  if (existing > 0) return;
  const templates = await ExitTaskTemplate.find({ active: true }).sort({ sort: 1 });
  if (!templates.length) return;
  await ExitTask.insertMany(
    templates.map((tpl) => ({
      exitId: exit.externalId,
      title: tpl.title,
      description: tpl.description,
      owner: tpl.owner,
      assigneeId: tpl.owner === "employee" ? exit.kekaEmployeeId : tpl.owner === "manager" ? empManagerId : undefined,
      dueDate: addDays(exit.lastWorkingDay, -Math.max(0, tpl.daysBefore)),
      sort: tpl.sort,
    }))
  );
}

/** Keeps Employee + FnFSettlement synced for Keka v1 API / zo-alum-demo. */
async function syncExitedEmployee(exit: IExit, emp: IEmployee) {
  emp.employmentStatus = 1;
  emp.hrmsStatus = "exited";
  emp.exitDate = exit.lastWorkingDay;
  emp.exitReason = exit.reason;
  emp.exitType = exit.type === "resignation" ? 0 : 1;
  emp.resignationSubmittedDate = exit.noticeDate;
  emp.noticePeriodDays = exit.noticeDays;
  await emp.save();

  await FnFSettlement.findOneAndUpdate(
    { kekaEmployeeId: emp.kekaEmployeeId },
    {
      $setOnInsert: {
        kekaEmployeeId: emp.kekaEmployeeId,
        employeeNumber: emp.employeeNumber,
        panNumber: emp.panNumber ?? emp.financialDetails?.panNumber,
        uanNumber: emp.financialDetails?.pfAccountInformation?.universalAccountNumber,
        pfNumber: emp.financialDetails?.pfAccountInformation?.pfNumber,
        esiNumber: emp.financialDetails?.esiAccountInformation?.esiNumber,
      },
      $set: {
        terminationType: exit.type === "resignation" ? "Voluntary" : "Involuntary",
        terminationReason: exit.reason,
        terminationNoticeDate: exit.noticeDate,
        lastWorkingDay: exit.lastWorkingDay,
        settlementDate: exit.fnfSettledOn,
        okToRehire: exit.rehire === "yes" ? true : exit.rehire === "no" ? false : undefined,
        exitRequestStatus: exit.fnfStatus === "settled" ? "Settled" : "Pending",
      },
    },
    { upsert: true }
  );

  void notifyZoAlumExit({ employeeId: emp.kekaEmployeeId, employeeNumber: emp.employeeNumber });
}

export const getExitSettings = asyncHandler(async (_req, res) => {
  res.json({ succeeded: true, data: await getExitSettingsObj() });
});

export const updateExitSettings = asyncHandler(async (req, res) => {
  const cur = await getExitSettingsObj();
  const next = { ...cur, ...(req.body && typeof req.body === "object" ? req.body : {}) };
  await Setting.findOneAndUpdate({ key: "exits" }, { key: "exits", value: next }, { upsert: true });
  res.json({ succeeded: true, data: next });
});

export const listExits = asyncHandler(async (req, res) => {
  const { isAdmin, me, keys } = await getVisibleEmployeeKeys(req.user);
  const filter: Record<string, unknown> = {};
  if (typeof req.query.status === "string" && req.query.status) filter.status = req.query.status;
  if (typeof req.query.type === "string" && req.query.type) filter.type = req.query.type;
  if (typeof req.query.employeeId === "string" && req.query.employeeId) {
    const emp = await findEmployee(req.query.employeeId);
    if (!isAdmin && !(keys ?? []).includes(emp.kekaEmployeeId)) {
      throw new ApiError(403, "Forbidden.", "FORBIDDEN");
    }
    filter.kekaEmployeeId = emp.kekaEmployeeId;
  } else if (!isAdmin) {
    filter.$or = [
      { kekaEmployeeId: { $in: keys ?? [] } },
      ...(me ? [{ "reviewers.assigneeId": me }] : []),
    ];
  }
  const data = await ExitRecord.find(filter).sort({ createdAt: -1 }).limit(500);
  res.json({ succeeded: true, data });
});

export const getExit = asyncHandler(async (req, res) => {
  const exit = await ExitRecord.findOne({ externalId: String(req.params.id) });
  if (!exit) throw new ApiError(404, "Exit not found.", "NOT_FOUND");
  const { isAdmin, me, keys } = await getVisibleEmployeeKeys(req.user);
  const canView =
    isAdmin ||
    (keys ?? []).includes(exit.kekaEmployeeId) ||
    Boolean(me && exit.reviewers.some((r) => r.assigneeId === me));
  if (!canView) throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  const tasks = await ExitTask.find({ exitId: exit.externalId }).sort({ sort: 1, dueDate: 1 });
  res.json({ succeeded: true, data: { exit, tasks } });
});

export const initiateExit = asyncHandler(async (req, res) => {
  const input = z
    .object({
      employeeId: z.string().min(1),
      type: z.enum(["resignation", "termination"]).default("resignation"),
      reason: z.string().min(2),
      comment: z.string().optional(),
      noticeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(() => todayIST()),
      preferredLwd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      noticeDaysOverride: z.number().int().min(0).max(180).optional(),
    })
    .parse(req.body ?? {});

  const emp = await findEmployee(input.employeeId);
  const isAdmin = isAdminOrHr(req.user);
  const me = await getViewerEmployeeKey(req.user);
  const isSelfResign = input.type === "resignation" && Boolean(me && emp.kekaEmployeeId === me);
  const isManager = Boolean(me && emp.reportsTo?.id === me);
  if (!isAdmin && !isSelfResign && !isManager) {
    throw new ApiError(403, "Only HR, admin, the reporting manager, or the employee (resignation) can initiate an exit.", "FORBIDDEN");
  }
  const existing = await ExitRecord.findOne({ kekaEmployeeId: emp.kekaEmployeeId, status: { $in: ["under_review", "in_progress"] } });
  if (existing) throw new ApiError(409, "An active exit already exists for this employee.", "EXIT_EXISTS");

  const s = await getExitSettingsObj();
  const noticeDays = input.noticeDaysOverride ?? s.noticeDays[emp.employmentType] ?? 30;
  const offset = s.countNoticeDay && noticeDays > 0 ? noticeDays - 1 : noticeDays;
  const policyLwd = addDays(input.noticeDate, offset);
  const lastWorkingDay = input.preferredLwd ?? policyLwd;
  const needsApproval = input.type === "termination" ? s.terminationApproval : s.review === "approval";

  const reviewers = (s.approvers as Array<"manager" | "hr">).map((who, i) => ({
    level: i + 1,
    who,
    assigneeId: who === "manager" ? emp.reportsTo?.id ?? null : null,
    status: (needsApproval ? (i === 0 ? "pending" : "waiting") : "accepted") as "waiting" | "pending" | "accepted" | "skipped",
  }));

  const exit = await ExitRecord.create({
    kekaEmployeeId: emp.kekaEmployeeId,
    employeeNumber: emp.employeeNumber,
    type: input.type,
    status: needsApproval ? "under_review" : "in_progress",
    requestedBy: req.user?.email,
    reason: input.reason,
    comment: input.comment,
    noticeDate: input.noticeDate,
    noticeDays,
    policyLwd,
    preferredLwd: input.preferredLwd,
    lastWorkingDay,
    reviewers,
    surveyRequired: s.surveyDefault,
    priorStatus: emp.hrmsStatus,
  });

  if (!needsApproval) {
    emp.hrmsStatus = "notice";
    emp.resignationSubmittedDate = input.noticeDate;
    emp.noticePeriodDays = noticeDays;
    await emp.save();
    await spawnExitTasks(exit, emp.reportsTo?.id);
  } else {
    await upsertInboxItem({
      kind: "exit.review",
      title: `Review ${input.type} for ${emp.displayName}`,
      body: input.reason,
      assigneeId: reviewers[0]?.assigneeId ?? undefined,
      assigneeRole: reviewers[0]?.who === "hr" || !reviewers[0]?.assigneeId ? "hr" : undefined,
      subjectId: emp.kekaEmployeeId,
      link: `/org/exits/${exit.externalId}`,
      dedupeKey: `exit:${exit.externalId}`,
    });
  }

  await logActivity(`exit:${exit.externalId}`, req.user?.name ?? "system", `Initiated ${input.type}`, req.user?.id, input.reason);
  await notifyUsers([emp.kekaEmployeeId, emp.reportsTo?.id, ...(await hrEmployeeIds())], {
    title: `${input.type === "resignation" ? "Resignation" : "Termination"} initiated for ${emp.displayName}`,
    body: `Last working day: ${lastWorkingDay}`,
    link: `/org/exits/${exit.externalId}`,
    ref: `exit:${exit.externalId}`,
  });

  res.status(201).json({ succeeded: true, data: exit });
});

export const reviewExit = asyncHandler(async (req, res) => {
  const input = z
    .object({
      action: z.enum(["accept", "retain", "withdraw"]),
      lastWorkingDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      rehire: z.enum(["yes", "no", "undecided"]).optional(),
      note: z.string().optional(),
    })
    .parse(req.body ?? {});

  const exit = await ExitRecord.findOne({ externalId: String(req.params.id) });
  if (!exit) throw new ApiError(404, "Exit not found.", "NOT_FOUND");
  const emp = await findEmployee(exit.kekaEmployeeId);

  if (input.action === "accept") {
    exit.status = "in_progress";
    if (input.lastWorkingDay) exit.lastWorkingDay = input.lastWorkingDay;
    if (input.rehire) exit.rehire = input.rehire;
    exit.reviewNote = input.note;
    exit.reviewedBy = req.user?.email;
    exit.reviewedAt = new Date();
    exit.reviewers = exit.reviewers.map((r) => ({ ...r, status: "accepted", by: req.user?.email, at: new Date().toISOString() }));
    await exit.save();
    emp.hrmsStatus = "notice";
    emp.resignationSubmittedDate = exit.noticeDate;
    emp.noticePeriodDays = exit.noticeDays;
    await emp.save();
    await spawnExitTasks(exit, emp.reportsTo?.id);
  } else {
    exit.status = input.action === "retain" ? "retained" : "withdrawn";
    exit.closedAt = new Date();
    exit.closedBy = req.user?.email;
    exit.closeNote = input.note;
    await exit.save();
    emp.hrmsStatus = (exit.priorStatus as typeof emp.hrmsStatus) || "active";
    await emp.save();
  }

  await closeInboxByDedupe(`exit:${exit.externalId}`, req.user?.email, input.note);
  await logActivity(`exit:${exit.externalId}`, req.user?.name ?? "system", `Exit ${input.action}`, req.user?.id, input.note);
  res.json({ succeeded: true, data: exit });
});

export const finalizeExit = asyncHandler(async (req, res) => {
  const input = z
    .object({
      rehire: z.enum(["yes", "no", "undecided"]).optional(),
      fnfStatus: z.enum(["pending", "settled"]).optional(),
      fnfSettledOn: z.string().optional(),
      fnfNote: z.string().optional(),
      note: z.string().optional(),
    })
    .parse(req.body ?? {});

  const exit = await ExitRecord.findOne({ externalId: String(req.params.id) });
  if (!exit) throw new ApiError(404, "Exit not found.", "NOT_FOUND");
  const emp = await findEmployee(exit.kekaEmployeeId);

  exit.status = "exited";
  if (input.rehire) exit.rehire = input.rehire;
  if (input.fnfStatus) exit.fnfStatus = input.fnfStatus;
  if (input.fnfSettledOn) exit.fnfSettledOn = input.fnfSettledOn;
  if (input.fnfNote) exit.fnfNote = input.fnfNote;
  exit.closedAt = new Date();
  exit.closedBy = req.user?.email;
  exit.closeNote = input.note;
  await exit.save();

  await syncExitedEmployee(exit, emp);
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "admin",
    action: "EXIT_FINALIZED",
    entity: "exit",
    entityId: exit.externalId,
    summary: `Finalized exit for ${emp.employeeNumber} (LWD ${exit.lastWorkingDay})`,
  });
  res.json({ succeeded: true, data: exit });
});

export const submitExitSurvey = asyncHandler(async (req, res) => {
  const answers = z.record(z.string(), z.string()).parse(req.body?.survey ?? req.body ?? {});
  const exit = await ExitRecord.findOne({ externalId: String(req.params.id) });
  if (!exit) throw new ApiError(404, "Exit not found.", "NOT_FOUND");
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    if (!me || me !== exit.kekaEmployeeId) throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }
  exit.survey = answers;
  exit.surveyAt = new Date();
  await exit.save();
  res.json({ succeeded: true, data: exit });
});

export const patchExit = asyncHandler(async (req, res) => {
  const exit = await ExitRecord.findOne({ externalId: String(req.params.id) });
  if (!exit) throw new ApiError(404, "Exit not found.", "NOT_FOUND");
  const b = req.body ?? {};
  const isAdmin = isAdminOrHr(req.user);
  const meKey = await getViewerEmployeeKey(req.user);
  const emp = await findEmployee(exit.kekaEmployeeId);
  const isSelf = Boolean(meKey && meKey === exit.kekaEmployeeId);
  const isManager = Boolean(meKey && emp.reportsTo?.id === meKey);
  const isReviewer = Boolean(meKey && exit.reviewers.some((r) => r.assigneeId === meKey));
  if (!isAdmin && !isSelf && !isManager && !isReviewer) throw new ApiError(403, "Forbidden.", "FORBIDDEN");

  if (!isAdmin) {
    if (b.fnfStatus !== undefined || b.fnfSettledOn !== undefined || b.fnfNote !== undefined) {
      throw new ApiError(403, "Only HR/admin can update F&F settlement fields.", "FORBIDDEN");
    }
    if (b.status === "exited") {
      throw new ApiError(403, "Only HR/admin can finalize an exit.", "FORBIDDEN");
    }
    if (isSelf && !isManager && !isReviewer) {
      if (b.rehire !== undefined || b.reviewers !== undefined || b.reviewNote !== undefined || b.lastWorkingDay !== undefined) {
        throw new ApiError(403, "Forbidden.", "FORBIDDEN");
      }
      if (b.status !== undefined && b.status !== "withdrawn") {
        throw new ApiError(403, "Employees can only withdraw their own resignation.", "FORBIDDEN");
      }
      if (b.status === "withdrawn" && exit.status !== "under_review") {
        throw new ApiError(400, "Only pending resignations can be withdrawn.", "INVALID_STATE");
      }
    }
  }

  const allowed = ["status", "lastWorkingDay", "preferredLwd", "reviewers", "reviewNote", "rehire", "surveyRequired", "survey", "fnfStatus", "fnfSettledOn", "fnfNote", "closeNote", "comment"] as const;
  for (const key of allowed) {
    if (b[key] !== undefined) (exit as unknown as Record<string, unknown>)[key] = b[key];
  }
  if (b.survey !== undefined) exit.surveyAt = new Date();
  if (b.status === "in_progress" && !exit.reviewedAt) {
    exit.reviewedBy = req.user?.email;
    exit.reviewedAt = new Date();
  }
  if (["exited", "retained", "withdrawn"].includes(String(b.status)) && !exit.closedAt) {
    exit.closedBy = req.user?.email;
    exit.closedAt = new Date();
  }
  await exit.save();

  if (b.status === "in_progress") {
    emp.hrmsStatus = "notice";
    emp.resignationSubmittedDate = exit.noticeDate;
    emp.noticePeriodDays = exit.noticeDays;
    await emp.save();
    await spawnExitTasks(exit, emp.reportsTo?.id);
  } else if (b.status === "retained" || b.status === "withdrawn") {
    emp.hrmsStatus = (exit.priorStatus as typeof emp.hrmsStatus) || "active";
    await emp.save();
  } else if (b.status === "exited") {
    await syncExitedEmployee(exit, emp);
  }
  res.json({ succeeded: true, data: exit });
});
