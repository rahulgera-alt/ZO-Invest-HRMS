import { z } from "zod";
import { Department, DocumentType, ExitReason, LeaveType, Location, NoticePeriod } from "../../models/Lookups";
import { asyncHandler } from "../../utils/asyncHandler";

export const getLookups = asyncHandler(async (_req, res) => {
  const [departments, locations, noticePeriods, exitReasons, leaveTypes, documentTypes] = await Promise.all([
    Department.find({ active: true }).sort({ name: 1 }),
    Location.find({ active: true }).sort({ name: 1 }),
    NoticePeriod.find({ active: true }).sort({ durationInDays: 1 }),
    ExitReason.find({ active: true }).sort({ name: 1 }),
    LeaveType.find({ isActive: true }).sort({ name: 1 }),
    DocumentType.find({ active: true }).sort({ name: 1 }),
  ]);
  res.json({ succeeded: true, data: { departments, locations, noticePeriods, exitReasons, leaveTypes, documentTypes } });
});

export const createDepartment = asyncHandler(async (req, res) => {
  const { name, code } = z.object({ name: z.string().min(1), code: z.string().optional() }).parse(req.body ?? {});
  const doc = await Department.create({ name: name.trim(), code });
  res.status(201).json({ succeeded: true, data: doc });
});

export const createLocation = asyncHandler(async (req, res) => {
  const input = z.object({ name: z.string().min(1), city: z.string().optional(), state: z.string().optional() }).parse(req.body ?? {});
  const doc = await Location.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});

export const createNoticePeriod = asyncHandler(async (req, res) => {
  const input = z
    .object({ title: z.string().min(1), durationInDays: z.number().int().min(0), description: z.string().optional() })
    .parse(req.body ?? {});
  const doc = await NoticePeriod.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});

export const createExitReason = asyncHandler(async (req, res) => {
  const input = z.object({ name: z.string().min(1), exitType: z.number().int().default(0) }).parse(req.body ?? {});
  const doc = await ExitReason.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});

export const createDocumentType = asyncHandler(async (req, res) => {
  const input = z.object({ name: z.string().min(1), description: z.string().optional() }).parse(req.body ?? {});
  const doc = await DocumentType.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});
