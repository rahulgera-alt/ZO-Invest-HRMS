import { LeaveBalance, LeaveRequest } from "../../models/Leave";
import { LeaveType } from "../../models/Lookups";
import { toKekaLeaveBalance, toKekaLeaveRequest, toKekaLeaveType } from "../../services/kekaMapper";
import { asyncHandler } from "../../utils/asyncHandler";
import { kekaPaged, parseCsvParam, parsePageParams } from "../../utils/pagination";
import { resolveEmployeeKeys } from "./hrisController";

export const listKekaLeaveTypes = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const [total, rows] = await Promise.all([
    LeaveType.countDocuments({ isActive: true }),
    LeaveType.find({ isActive: true }).sort({ name: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaLeaveType), total, params));
});

export const listKekaLeaveBalances = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const filter: Record<string, unknown> = {};
  const empIds = parseCsvParam(req.query.employeeIds);
  if (empIds.length) {
    const resolved = await resolveEmployeeKeys(empIds);
    filter.kekaEmployeeId = { $in: resolved };
  }
  const [total, rows] = await Promise.all([
    LeaveBalance.countDocuments(filter),
    LeaveBalance.find(filter).sort({ employeeNumber: 1, leaveTypeName: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaLeaveBalance), total, params));
});

export const listKekaLeaveRequests = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const filter: Record<string, unknown> = {};
  const empIds = parseCsvParam(req.query.employeeIds);
  if (empIds.length) {
    const resolved = await resolveEmployeeKeys(empIds);
    filter.kekaEmployeeId = { $in: resolved };
  }
  const from = typeof req.query.from === "string" ? req.query.from.slice(0, 10) : "";
  const to = typeof req.query.to === "string" ? req.query.to.slice(0, 10) : "";
  if (from && to) {
    filter.fromDate = { $lte: to };
    filter.toDate = { $gte: from };
  } else if (from) {
    filter.toDate = { $gte: from };
  } else if (to) {
    filter.fromDate = { $lte: to };
  }

  const [total, rows] = await Promise.all([
    LeaveRequest.countDocuments(filter),
    LeaveRequest.find(filter).sort({ fromDate: -1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaLeaveRequest), total, params));
});
