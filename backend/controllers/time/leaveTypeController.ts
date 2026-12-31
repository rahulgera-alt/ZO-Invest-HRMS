import { z } from "zod";
import { Employee } from "../../models/Employee";
import { LeaveType } from "../../models/Lookups";
import { LeavePlan } from "../../models/TimeConfig";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";

export const listLeaveTypes = asyncHandler(async (req, res) => {
  const filter = req.query.includeInactive === "true" ? {} : { isActive: true };
  const data = await LeaveType.find(filter).sort({ sort: 1, name: 1 });
  res.json({ succeeded: true, data });
});

export const createLeaveType = asyncHandler(async (req, res) => {
  const input = z
    .object({
      name: z.string().min(1),
      identifier: z.string().min(1),
      description: z.string().optional(),
      isPaid: z.boolean().default(true),
      kind: z.string().optional(),
      accrual: z.enum(["monthly_upfront", "annual_fixed", "credits_only", "unlimited"]).optional(),
      policy: z.string().nullable().optional(),
      sort: z.number().int().optional(),
      isActive: z.boolean().default(true),
    })
    .parse(req.body ?? {});
  const doc = await LeaveType.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});

export const upsertLeaveType = asyncHandler(async (req, res) => {
  const b = req.body ?? {};
  const id = b.id || b.externalId;
  const existing = id ? await LeaveType.findOne({ externalId: String(id) }) : null;
  const payload = {
    ...(b.identifier || b.code ? { identifier: String(b.identifier ?? b.code).toUpperCase() } : {}),
    ...(b.name !== undefined ? { name: String(b.name).trim() } : {}),
    ...(b.isPaid !== undefined || b.paid !== undefined ? { isPaid: Boolean(b.isPaid ?? b.paid) } : {}),
    ...(b.isActive !== undefined || b.active !== undefined ? { isActive: Boolean(b.isActive ?? b.active) } : {}),
    ...(b.kind !== undefined ? { kind: String(b.kind) } : {}),
    ...(b.accrual !== undefined ? { accrual: b.accrual } : {}),
    ...(b.policy !== undefined ? { policy: b.policy } : {}),
    ...(b.sort !== undefined ? { sort: Number(b.sort) } : {}),
  };
  const doc = existing
    ? await LeaveType.findOneAndUpdate({ _id: existing._id }, { $set: payload }, { returnDocument: "after" })
    : await LeaveType.create({ identifier: String(b.identifier ?? b.code).toUpperCase(), name: String(b.name).trim(), ...payload });
  if (!doc) throw new ApiError(404, "Leave type not found.", "NOT_FOUND");
  res.json({ succeeded: true, data: doc });
});

export const listLeavePlans = asyncHandler(async (_req, res) => {
  const data = await LeavePlan.find().sort({ name: 1 });
  res.json({ succeeded: true, data });
});

export const upsertLeavePlan = asyncHandler(async (req, res) => {
  const input = z
    .object({
      externalId: z.string().optional(),
      name: z.string().min(1),
      description: z.string().optional(),
      isDefault: z.boolean().default(false),
      types: z
        .array(
          z.object({
            leaveTypeId: z.string().min(1),
            configured: z.boolean().default(true),
            accrual: z.enum(["monthly_upfront", "annual_fixed", "credits_only", "unlimited"]).default("annual_fixed"),
            quota: z.number().min(0).default(0),
            deductsAbsence: z.boolean().default(false),
            sandwich: z.boolean().default(true),
            allowHalfDay: z.boolean().default(true),
            allowNegative: z.boolean().default(false),
            requiresApproval: z.boolean().default(true),
            yearEnd: z.enum(["reset", "carry", "encash"]).default("reset"),
            yearEndCap: z.number().nullable().optional(),
          })
        )
        .default([]),
    })
    .parse(req.body ?? {});
  if (input.isDefault) await LeavePlan.updateMany({}, { $set: { isDefault: false } });
  const data = input.externalId
    ? await LeavePlan.findOneAndUpdate({ externalId: input.externalId }, input, { upsert: true, returnDocument: "after" })
    : await LeavePlan.findOneAndUpdate({ name: input.name }, input, { upsert: true, returnDocument: "after" });
  res.status(201).json({ succeeded: true, data });
});

export const assignLeavePlan = asyncHandler(async (req, res) => {
  const { employeeIds, planId } = z.object({ employeeIds: z.array(z.string()).min(1), planId: z.string().min(1) }).parse(req.body ?? {});
  const result = await Employee.updateMany(
    { $or: [{ kekaEmployeeId: { $in: employeeIds } }, { employeeNumber: { $in: employeeIds.map((s) => s.toUpperCase()) } }] },
    { $set: { leavePlanId: planId } }
  );
  res.json({ succeeded: true, modified: result.modifiedCount });
});

export const deleteLeavePlan = asyncHandler(async (req, res) => {
  const plan = await LeavePlan.findOneAndDelete({ externalId: String(req.params.id) });
  if (!plan) throw new ApiError(404, "Leave plan not found.", "NOT_FOUND");
  await Employee.updateMany({ leavePlanId: plan.externalId }, { $unset: { leavePlanId: 1 } });
  res.json({ succeeded: true });
});
