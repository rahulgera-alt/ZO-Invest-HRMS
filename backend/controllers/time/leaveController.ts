import { z } from "zod";
import { AuditLog } from "../../models/AuditLog";
import { Employee } from "../../models/Employee";
import { LeaveBalance, LeaveRequest } from "../../models/Leave";
import { LeaveType } from "../../models/Lookups";
import { Holiday, Setting } from "../../models/Settings";
import { LeaveCredit, LeavePlan, LeaveYearEnd } from "../../models/TimeConfig";
import { closeInboxByDedupe, notifyUsers, upsertInboxItem } from "../../services/notifyService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { computeLeaveDates, totalLeaveDays, type Session } from "../../utils/dates";
import { findEmployee, getViewerEmployeeKey, getVisibleEmployeeKeys, isAdminOrHr } from "../../utils/identity";

const leaveBalanceSchema = z.object({
  employeeId: z.string().min(1),
  leaveTypeId: z.string().min(1),
  year: z.number().int().min(2000).max(2100).default(() => new Date().getUTCFullYear()),
  openingBalance: z.number().default(0),
  accruedAmount: z.number().default(0),
  consumedAmount: z.number().default(0),
  availableBalance: z.number().default(0),
  pendingAmount: z.number().default(0),
});

const leaveRequestSchema = z.object({
  employeeId: z.string().min(1),
  leaveTypeId: z.string().min(1),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fromSession: z.union([z.number().int(), z.string()]).optional(),
  toSession: z.union([z.number().int(), z.string()]).optional(),
  fromSessionLabel: z.string().optional(),
  toSessionLabel: z.string().optional(),
  numberOfDays: z.number().positive(),
  dates: z
    .array(
      z.object({
        date: z.string(),
        portion: z.number(),
        half: z.enum(["", "First Half", "Second Half"]),
        off: z.enum(["", "Weekly off", "Holiday"]),
      })
    )
    .optional(),
  isUnpaid: z.boolean().default(false),
  status: z.enum(["recorded", "pending", "approved", "rejected", "cancelled"]).default("pending"),
  note: z.string().optional(),
  createdById: z.string().nullable().optional(),
});

export const listLeaveCredits = asyncHandler(async (req, res) => {
  const { isAdmin, keys } = await getVisibleEmployeeKeys(req.user);
  const filter: Record<string, unknown> = {};
  if (typeof req.query.employeeId === "string" && req.query.employeeId) {
    const emp = await findEmployee(req.query.employeeId);
    if (!isAdmin && !(keys ?? []).includes(emp.kekaEmployeeId)) {
      throw new ApiError(403, "Forbidden.", "FORBIDDEN");
    }
    filter.kekaEmployeeId = emp.kekaEmployeeId;
  } else if (!isAdmin) {
    filter.kekaEmployeeId = { $in: keys ?? [] };
  }
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 500));
  const data = await LeaveCredit.find(filter).sort({ effectiveOn: -1 }).limit(limit);
  res.json({ succeeded: true, data });
});

export const createLeaveCredit = asyncHandler(async (req, res) => {
  const input = z
    .object({
      employeeId: z.string().min(1),
      leaveTypeId: z.string().min(1),
      days: z.number(),
      effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      expiresOn: z.string().optional(),
      reason: z.string().min(2),
      source: z.enum(["manual", "opening", "year_end", "comp_off"]).default("manual"),
    })
    .parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  const lt = await LeaveType.findOne({ $or: [{ externalId: input.leaveTypeId }, { identifier: input.leaveTypeId.toUpperCase() }] });
  if (!lt) throw new ApiError(404, "Leave type not found.", "NOT_FOUND");
  const credit = await LeaveCredit.create({
    kekaEmployeeId: emp.kekaEmployeeId,
    employeeNumber: emp.employeeNumber,
    leaveTypeId: lt.externalId,
    days: input.days,
    effectiveOn: input.effectiveOn,
    expiresOn: input.expiresOn,
    reason: input.reason,
    source: input.source,
    createdBy: req.user?.email,
  });

  const year = Number(input.effectiveOn.slice(0, 4));
  await LeaveBalance.findOneAndUpdate(
    { kekaEmployeeId: emp.kekaEmployeeId, leaveTypeId: lt.externalId, year },
    {
      $setOnInsert: { employeeNumber: emp.employeeNumber, leaveTypeName: lt.name },
      $inc: { accruedAmount: input.days, availableBalance: input.days },
    },
    { upsert: true }
  );
  res.status(201).json({ succeeded: true, data: credit });
});

export const deleteLeaveCredit = asyncHandler(async (req, res) => {
  const credit = await LeaveCredit.findOneAndDelete({ externalId: String(req.params.id) });
  if (!credit) throw new ApiError(404, "Leave credit not found.", "NOT_FOUND");
  const year = Number(credit.effectiveOn.slice(0, 4));
  await LeaveBalance.findOneAndUpdate(
    { kekaEmployeeId: credit.kekaEmployeeId, leaveTypeId: credit.leaveTypeId, year },
    { $inc: { accruedAmount: -credit.days, availableBalance: -credit.days } }
  );
  res.json({ succeeded: true });
});

export const upsertLeaveBalance = asyncHandler(async (req, res) => {
  const input = leaveBalanceSchema.parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  const lt = await LeaveType.findOne({ $or: [{ externalId: input.leaveTypeId }, { identifier: input.leaveTypeId.toUpperCase() }] });
  if (!lt) throw new ApiError(404, "Leave type not found.", "NOT_FOUND");
  const bal = await LeaveBalance.findOneAndUpdate(
    { kekaEmployeeId: emp.kekaEmployeeId, leaveTypeId: lt.externalId, year: input.year },
    {
      employeeNumber: emp.employeeNumber,
      leaveTypeName: lt.name,
      openingBalance: input.openingBalance,
      accruedAmount: input.accruedAmount,
      consumedAmount: input.consumedAmount,
      availableBalance: input.availableBalance,
      pendingAmount: input.pendingAmount,
    },
    { upsert: true, returnDocument: "after" }
  );
  res.json({ succeeded: true, data: bal });
});

export const listLeaveRequestsAdmin = asyncHandler(async (req, res) => {
  const { isAdmin, keys } = await getVisibleEmployeeKeys(req.user);
  const filter: Record<string, unknown> = {};
  if (typeof req.query.status === "string" && req.query.status) filter.status = req.query.status;
  if (typeof req.query.employeeId === "string" && req.query.employeeId) {
    const emp = await findEmployee(req.query.employeeId);
    if (!isAdmin && !(keys ?? []).includes(emp.kekaEmployeeId)) {
      throw new ApiError(403, "Forbidden.", "FORBIDDEN");
    }
    filter.kekaEmployeeId = emp.kekaEmployeeId;
  } else if (!isAdmin) {
    filter.kekaEmployeeId = { $in: keys ?? [] };
  }
  const limit = Math.min(2000, Math.max(1, Number(req.query.limit) || 1000));
  const data = await LeaveRequest.find(filter).sort({ createdAt: -1 }).limit(limit);
  res.json({ succeeded: true, data });
});

export const createLeaveRequest = asyncHandler(async (req, res) => {
  const input = leaveRequestSchema.parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  const isAdmin = isAdminOrHr(req.user);
  const me = await getViewerEmployeeKey(req.user);
  if (!isAdmin && (!me || me !== emp.kekaEmployeeId)) {
    throw new ApiError(403, "You can only create leave requests for yourself.", "FORBIDDEN");
  }
  const lt = await LeaveType.findOne({ $or: [{ externalId: input.leaveTypeId }, { identifier: input.leaveTypeId.toUpperCase() }] });
  if (!lt) throw new ApiError(404, "Leave type not found.", "NOT_FOUND");

  let status = input.status;
  if (!isAdmin) {
    if (status === "approved" || status === "rejected" || status === "cancelled") {
      throw new ApiError(403, "Only HR/admin can create leave requests with a decided status.", "FORBIDDEN");
    }
    const plan = emp.leavePlanId
      ? await LeavePlan.findOne({ externalId: emp.leavePlanId }).lean()
      : await LeavePlan.findOne({ isDefault: true }).lean();
    const rule = plan?.types.find((t) => t.leaveTypeId === lt.externalId);
    const requiresApproval = rule?.requiresApproval ?? true;
    status = requiresApproval ? "pending" : "recorded";
  }

  const fromSessionLabel = input.fromSessionLabel ?? (typeof input.fromSession === "string" ? input.fromSession : "First Half");
  const toSessionLabel = input.toSessionLabel ?? (typeof input.toSession === "string" ? input.toSession : "Second Half");
  const lr = await LeaveRequest.create({
    kekaEmployeeId: emp.kekaEmployeeId,
    employeeNumber: emp.employeeNumber,
    leaveTypeId: lt.externalId,
    leaveTypeName: lt.name,
    fromDate: input.fromDate,
    toDate: input.toDate,
    fromSession: fromSessionLabel === "Second Half" ? 1 : 0,
    toSession: toSessionLabel === "First Half" ? 0 : 1,
    fromSessionLabel,
    toSessionLabel,
    numberOfDays: input.numberOfDays,
    dates: input.dates ?? [],
    isUnpaid: input.isUnpaid || !lt.isPaid,
    status,
    note: input.note,
    createdById: isAdmin ? (input.createdById ?? null) : (me ?? null),
  });
  res.status(201).json({ succeeded: true, data: lr });
});

export const decideLeaveRequest = asyncHandler(async (req, res) => {
  const { status, decisionNote } = z
    .object({ status: z.enum(["approved", "rejected", "cancelled"]), decisionNote: z.string().optional() })
    .parse(req.body ?? {});
  const lr = await LeaveRequest.findOneAndUpdate(
    { externalId: String(req.params.id) },
    { status, decisionNote, decidedBy: req.user?.email, decidedAt: new Date() },
    { returnDocument: "after" }
  );
  if (!lr) throw new ApiError(404, "Leave request not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: lr });
});

export const applyLeave = asyncHandler(async (req, res) => {
  const input = z
    .object({
      employeeId: z.string().min(1),
      leaveTypeId: z.string().min(1),
      fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      fromSession: z.enum(["First Half", "Second Half"]).default("First Half"),
      toSession: z.enum(["First Half", "Second Half"]).default("Second Half"),
      note: z.string().optional(),
    })
    .parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    if (!me || me !== emp.kekaEmployeeId) throw new ApiError(403, "You can only apply leave for yourself.", "FORBIDDEN");
  }
  const lt = await LeaveType.findOne({ $or: [{ externalId: input.leaveTypeId }, { identifier: input.leaveTypeId.toUpperCase() }] });
  if (!lt) throw new ApiError(404, "Leave type not found.", "NOT_FOUND");

  const plan = emp.leavePlanId
    ? await LeavePlan.findOne({ externalId: emp.leavePlanId })
    : await LeavePlan.findOne({ isDefault: true });
  const rule = plan?.types.find((t) => t.leaveTypeId === lt.externalId);
  const sandwich = rule?.sandwich ?? true;
  const requiresApproval = rule?.requiresApproval ?? true;

  const [holRows, attSetting] = await Promise.all([
    Holiday.find({ date: { $gte: input.fromDate, $lte: input.toDate } }).lean(),
    Setting.findOne({ key: "attendance" }).lean(),
  ]);
  const weeklyOffs = ((attSetting?.value as { weeklyOffs?: number[] })?.weeklyOffs) ?? [0, 6];
  const holidaySet = new Set(holRows.map((h) => h.date));
  const days = computeLeaveDates(input.fromDate, input.toDate, input.fromSession as Session, input.toSession as Session, holidaySet, weeklyOffs, sandwich);
  const numberOfDays = totalLeaveDays(days);
  if (numberOfDays <= 0) throw new ApiError(400, "Selected range contains 0 leave days.", "ZERO_DAYS");

  const lr = await LeaveRequest.create({
    kekaEmployeeId: emp.kekaEmployeeId,
    employeeNumber: emp.employeeNumber,
    leaveTypeId: lt.externalId,
    leaveTypeName: lt.name,
    fromDate: input.fromDate,
    toDate: input.toDate,
    fromSession: input.fromSession === "Second Half" ? 1 : 0,
    toSession: input.toSession === "First Half" ? 0 : 1,
    numberOfDays,
    isUnpaid: !lt.isPaid,
    status: requiresApproval ? "pending" : "approved",
    note: input.note,
  });

  const year = Number(input.fromDate.slice(0, 4));
  if (requiresApproval) {
    await LeaveBalance.findOneAndUpdate(
      { kekaEmployeeId: emp.kekaEmployeeId, leaveTypeId: lt.externalId, year },
      { $setOnInsert: { employeeNumber: emp.employeeNumber, leaveTypeName: lt.name }, $inc: { pendingAmount: numberOfDays } },
      { upsert: true }
    );
    await upsertInboxItem({
      kind: "leave.approval",
      title: `${emp.displayName} applied for ${numberOfDays}d ${lt.name} (${input.fromDate} – ${input.toDate})`,
      body: input.note,
      assigneeId: emp.reportsTo?.id,
      assigneeRole: emp.reportsTo?.id ? undefined : "hr",
      subjectId: emp.kekaEmployeeId,
      link: "/inbox",
      dedupeKey: `leave:${lr.externalId}`,
    });
  } else {
    await LeaveBalance.findOneAndUpdate(
      { kekaEmployeeId: emp.kekaEmployeeId, leaveTypeId: lt.externalId, year },
      { $setOnInsert: { employeeNumber: emp.employeeNumber, leaveTypeName: lt.name }, $inc: { consumedAmount: numberOfDays, availableBalance: -numberOfDays } },
      { upsert: true }
    );
  }
  res.status(201).json({ succeeded: true, data: lr, breakdown: days });
});

export const decideLeaveAndBalance = asyncHandler(async (req, res) => {
  const { status, decisionNote, cancelNote } = z
    .object({
      status: z.enum(["approved", "rejected", "cancelled"]),
      decisionNote: z.string().optional(),
      cancelNote: z.string().optional(),
    })
    .parse(req.body ?? {});
  const lr = await LeaveRequest.findOne({ externalId: String(req.params.id) });
  if (!lr) throw new ApiError(404, "Leave request not found.", "NOT_FOUND");
  const isAdmin = isAdminOrHr(req.user);
  const me = await getViewerEmployeeKey(req.user);
  const owner = await Employee.findOne({ kekaEmployeeId: lr.kekaEmployeeId }).select({ reportsTo: 1 }).lean();
  const isManager = Boolean(me && owner?.reportsTo?.id === me);
  const isSelf = Boolean(me && lr.kekaEmployeeId === me);

  if (status === "cancelled") {
    if (!isAdmin && !isSelf && !isManager) throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  } else if (!isAdmin && !isManager) {
    throw new ApiError(403, "Only HR, admin, or the reporting manager can decide leave requests.", "FORBIDDEN");
  }

  const prev = lr.status;
  lr.status = status;
  if (status === "cancelled") {
    lr.cancelledById = me ?? req.user?.id ?? null;
    lr.cancelledAt = new Date();
    lr.cancelNote = cancelNote ?? decisionNote;
  } else {
    lr.decisionNote = decisionNote;
    lr.decidedBy = req.user?.email;
    lr.decidedById = me ?? req.user?.id ?? null;
    lr.decidedAt = new Date();
  }
  await lr.save();

  const year = Number(lr.fromDate.slice(0, 4));
  if (prev === "pending" && status === "approved") {
    await LeaveBalance.findOneAndUpdate(
      { kekaEmployeeId: lr.kekaEmployeeId, leaveTypeId: lr.leaveTypeId, year },
      { $inc: { pendingAmount: -lr.numberOfDays, consumedAmount: lr.numberOfDays, availableBalance: -lr.numberOfDays } }
    );
  } else if (prev === "pending" && (status === "rejected" || status === "cancelled")) {
    await LeaveBalance.findOneAndUpdate(
      { kekaEmployeeId: lr.kekaEmployeeId, leaveTypeId: lr.leaveTypeId, year },
      { $inc: { pendingAmount: -lr.numberOfDays } }
    );
  } else if ((prev === "approved" || prev === "recorded") && status === "cancelled") {
    await LeaveBalance.findOneAndUpdate(
      { kekaEmployeeId: lr.kekaEmployeeId, leaveTypeId: lr.leaveTypeId, year },
      { $inc: { consumedAmount: -lr.numberOfDays, availableBalance: lr.numberOfDays } }
    );
  }

  await closeInboxByDedupe(`leave:${lr.externalId}`, req.user?.email, decisionNote ?? cancelNote);
  await notifyUsers([lr.kekaEmployeeId], {
    title: `Your ${lr.leaveTypeName} (${lr.fromDate}) was ${status}`,
    body: decisionNote ?? cancelNote,
    link: "/me/leave",
    ref: `leave:${lr.externalId}`,
  });
  res.json({ succeeded: true, data: lr });
});

export const listLeaveYearEnd = asyncHandler(async (req, res) => {
  const { isAdmin, keys } = await getVisibleEmployeeKeys(req.user);
  const filter: Record<string, unknown> = {};
  if (req.query.year) filter.year = Number(req.query.year);
  if (typeof req.query.employeeId === "string" && req.query.employeeId) {
    const emp = await findEmployee(req.query.employeeId);
    if (!isAdmin && !(keys ?? []).includes(emp.kekaEmployeeId)) {
      throw new ApiError(403, "Forbidden.", "FORBIDDEN");
    }
    filter.kekaEmployeeId = emp.kekaEmployeeId;
  } else if (!isAdmin) {
    filter.kekaEmployeeId = { $in: keys ?? [] };
  }
  const data = await LeaveYearEnd.find(filter).sort({ year: -1, processedAt: -1 }).limit(2000).lean();
  res.json({ succeeded: true, data });
});

export const recordLeaveYearEnd = asyncHandler(async (req, res) => {
  const input = z
    .object({
      planId: z.string().optional(),
      employeeId: z.string().min(1),
      leaveTypeId: z.string().min(1),
      year: z.number().int().min(2000).max(2100),
      closing: z.number(),
      carried: z.number(),
      encashed: z.number(),
      lapsed: z.number(),
    })
    .parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  const doc = await LeaveYearEnd.findOneAndUpdate(
    { kekaEmployeeId: emp.kekaEmployeeId, leaveTypeId: input.leaveTypeId, year: input.year },
    {
      $set: {
        planId: input.planId,
        closing: input.closing,
        carried: input.carried,
        encashed: input.encashed,
        lapsed: input.lapsed,
        processedBy: req.user?.email,
        processedAt: new Date(),
      },
    },
    { upsert: true, returnDocument: "after" }
  );
  res.status(201).json({ succeeded: true, data: doc });
});

export const runLeaveYearEnd = asyncHandler(async (req, res) => {
  const { year } = z.object({ year: z.number().int().min(2000).max(2100) }).parse(req.body ?? {});
  const plans = await LeavePlan.find();
  const defaultPlan = plans.find((p) => p.isDefault);
  const emps = await Employee.find({ employmentStatus: 0 });
  let processed = 0;

  for (const emp of emps) {
    const plan = plans.find((p) => p.externalId === emp.leavePlanId) ?? defaultPlan;
    if (!plan) continue;
    for (const rule of plan.types.filter((t) => t.configured)) {
      const existing = await LeaveYearEnd.findOne({ kekaEmployeeId: emp.kekaEmployeeId, leaveTypeId: rule.leaveTypeId, year });
      if (existing) continue;
      const bal = await LeaveBalance.findOne({ kekaEmployeeId: emp.kekaEmployeeId, leaveTypeId: rule.leaveTypeId, year });
      const closing = Math.max(0, bal?.availableBalance ?? 0);
      const cap = rule.yearEndCap ?? closing;
      const carried = rule.yearEnd === "carry" ? Math.min(closing, cap) : 0;
      const encashed = rule.yearEnd === "encash" ? Math.min(closing, cap) : 0;
      const lapsed = Math.max(0, closing - carried - encashed);

      await LeaveYearEnd.create({
        planId: plan.externalId,
        kekaEmployeeId: emp.kekaEmployeeId,
        leaveTypeId: rule.leaveTypeId,
        year,
        closing,
        carried,
        encashed,
        lapsed,
        processedBy: req.user?.email,
      });
      if (carried > 0) {
        await LeaveBalance.findOneAndUpdate(
          { kekaEmployeeId: emp.kekaEmployeeId, leaveTypeId: rule.leaveTypeId, year: year + 1 },
          {
            $setOnInsert: { employeeNumber: emp.employeeNumber, leaveTypeName: bal?.leaveTypeName ?? "Leave" },
            $inc: { openingBalance: carried, availableBalance: carried },
          },
          { upsert: true }
        );
      }
      processed++;
    }
  }
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "admin",
    action: "LEAVE_YEAR_END",
    entity: "leave",
    summary: `Processed year-end ${year} for ${processed} balance(s)`,
  });
  res.json({ succeeded: true, year, processed });
});
