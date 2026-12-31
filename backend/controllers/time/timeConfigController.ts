import { z } from "zod";
import { Employee } from "../../models/Employee";
import { Holiday, Setting } from "../../models/Settings";
import { TimePolicy } from "../../models/TimeConfig";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";

const DEFAULT_ATT_SETTINGS = {
  shiftStart: "10:00:00",
  shiftEnd: "19:00:00",
  graceMinutes: 0,
  breakMinutes: 60,
  weeklyOffs: [0, 6],
  compOffExpiryDays: 90,
};

export const getAttendanceSettings = asyncHandler(async (_req, res) => {
  const row = await Setting.findOne({ key: "attendance" }).lean();
  const lastSync = await Setting.findOne({ key: "cosec_last_sync" }).lean();
  res.json({ succeeded: true, data: { ...DEFAULT_ATT_SETTINGS, ...((row?.value as object) ?? {}) }, lastCosecSync: lastSync?.value ?? null });
});

export const updateAttendanceSettings = asyncHandler(async (req, res) => {
  const patch = z
    .object({
      shiftStart: z.string().regex(/^\d{2}:\d{2}:\d{2}$/).optional(),
      shiftEnd: z.string().regex(/^\d{2}:\d{2}:\d{2}$/).optional(),
      graceMinutes: z.number().int().min(0).max(180).optional(),
      breakMinutes: z.number().int().min(0).max(180).optional(),
      weeklyOffs: z.array(z.number().int().min(0).max(6)).optional(),
      compOffExpiryDays: z.number().int().min(1).max(365).optional(),
    })
    .parse(req.body ?? {});
  const cur = await Setting.findOne({ key: "attendance" }).lean();
  const value = { ...DEFAULT_ATT_SETTINGS, ...((cur?.value as object) ?? {}), ...patch };
  await Setting.findOneAndUpdate({ key: "attendance" }, { key: "attendance", value }, { upsert: true });
  res.json({ succeeded: true, data: value });
});

export const listHolidays = asyncHandler(async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (typeof req.query.year === "string" && /^\d{4}$/.test(req.query.year)) {
    filter.date = new RegExp(`^${req.query.year}-`);
  }
  const data = await Holiday.find(filter).sort({ date: 1 });
  res.json({ succeeded: true, data });
});

export const upsertHoliday = asyncHandler(async (req, res) => {
  const input = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().min(1) }).parse(req.body ?? {});
  const data = await Holiday.findOneAndUpdate({ date: input.date }, input, { upsert: true, returnDocument: "after" });
  res.status(201).json({ succeeded: true, data });
});

export const deleteHoliday = asyncHandler(async (req, res) => {
  await Holiday.deleteOne({ $or: [{ externalId: String(req.params.id) }, { date: String(req.params.id) }] });
  res.json({ succeeded: true });
});

export const listTimePolicies = asyncHandler(async (_req, res) => {
  const data = await TimePolicy.find().sort({ name: 1 });
  res.json({ succeeded: true, data });
});

export const upsertTimePolicy = asyncHandler(async (req, res) => {
  const input = z
    .object({
      externalId: z.string().optional(),
      name: z.string().min(1),
      description: z.string().optional(),
      config: z.record(z.string(), z.unknown()).default({}),
      isDefault: z.boolean().default(false),
    })
    .parse(req.body ?? {});
  if (input.isDefault) await TimePolicy.updateMany({}, { $set: { isDefault: false } });
  const data = input.externalId
    ? await TimePolicy.findOneAndUpdate({ externalId: input.externalId }, input, { returnDocument: "after", upsert: true })
    : await TimePolicy.findOneAndUpdate({ name: input.name }, input, { returnDocument: "after", upsert: true });
  res.status(201).json({ succeeded: true, data });
});

export const deleteTimePolicy = asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const policy = await TimePolicy.findOneAndDelete({ externalId: id });
  if (!policy) throw new ApiError(404, "Time policy not found.", "NOT_FOUND");
  await Employee.updateMany({ timePolicyId: policy.externalId }, { $unset: { timePolicyId: 1 } });
  res.json({ succeeded: true });
});

export const assignTimePolicy = asyncHandler(async (req, res) => {
  const { employeeIds, policyId } = z.object({ employeeIds: z.array(z.string()).min(1), policyId: z.string().min(1) }).parse(req.body ?? {});
  const result = await Employee.updateMany(
    { $or: [{ kekaEmployeeId: { $in: employeeIds } }, { employeeNumber: { $in: employeeIds.map((s) => s.toUpperCase()) } }] },
    { $set: { timePolicyId: policyId } }
  );
  res.json({ succeeded: true, modified: result.modifiedCount });
});
