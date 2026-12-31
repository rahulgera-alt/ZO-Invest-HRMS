import { Employee } from "../../models/Employee";
import {
  EmployeeSalary,
  FnFSettlement,
  Form16Record,
  PayBatch,
  PayBatchPayment,
  PayCycle,
  PayGroup,
  PayRegisterEntry,
  SalaryComponent,
  SalaryStructure,
} from "../../models/Payroll";
import {
  toKekaEmployeeSalary,
  toKekaFinancialDetails,
  toKekaFnf,
  toKekaForm16,
  toKekaPayBatch,
  toKekaPayBatchPayment,
  toKekaPayCycle,
  toKekaPayGroup,
  toKekaPayRegisterRow,
  toKekaSalaryComponent,
  toKekaSalaryStructure,
} from "../../services/kekaMapper";
import { readFile } from "../../services/storageService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { kekaPaged, kekaSingle, parseCsvParam, parsePageParams } from "../../utils/pagination";
import { parseEmploymentStatus, resolveEmployeeKeys } from "./hrisController";

function parseFinancialYearParam(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const s = String(raw).trim();
  const four = /^(\d{4})$/.exec(s);
  if (four) return Number(four[1]);
  const fy = /^FY\s*(\d{4})/i.exec(s);
  if (fy) return Number(fy[1]);
  return null;
}

export const listKekaFinancialDetails = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const empIds = parseCsvParam(req.query.employeeIds);
  const filter: Record<string, unknown> = {};
  if (empIds.length) {
    filter.$or = [
      { kekaEmployeeId: { $in: empIds } },
      { employeeNumber: { $in: empIds.map((s) => s.toUpperCase()) } },
    ];
  }
  const [total, rows] = await Promise.all([
    Employee.countDocuments(filter),
    Employee.find(filter).sort({ employeeNumber: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaFinancialDetails), total, params));
});

export const listKekaSalaryComponents = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const [total, rows] = await Promise.all([
    SalaryComponent.countDocuments({ active: true }),
    SalaryComponent.find({ active: true }).sort({ title: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaSalaryComponent), total, params));
});

export const listKekaSalaryStructures = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const [total, rows] = await Promise.all([
    SalaryStructure.countDocuments({ active: true }),
    SalaryStructure.find({ active: true }).sort({ title: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaSalaryStructure), total, params));
});

export const listKekaSalaries = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const filter: Record<string, unknown> = { isCurrent: true };

  const status = parseEmploymentStatus(req.query.employmentStatus);
  if (status !== null) filter.employmentStatus = status;

  const empIds = parseCsvParam(req.query.employeeIds);
  if (empIds.length) {
    const resolved = await resolveEmployeeKeys(empIds);
    filter.kekaEmployeeId = { $in: resolved };
  }

  const [total, rows] = await Promise.all([
    EmployeeSalary.countDocuments(filter),
    EmployeeSalary.find(filter).sort({ employeeNumber: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaEmployeeSalary), total, params));
});

export const listKekaPayGroups = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const [total, rows] = await Promise.all([
    PayGroup.countDocuments({ active: true }),
    PayGroup.find({ active: true }).sort({ name: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaPayGroup), total, params));
});

export const listKekaPayCycles = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const filter = { payGroupId: String(req.params.payGroupId) };
  const [total, rows] = await Promise.all([
    PayCycle.countDocuments(filter),
    PayCycle.find(filter).sort({ cycleYear: -1, cycleMonth: -1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaPayCycle), total, params));
});

export const listKekaPayRegister = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const filter: Record<string, unknown> = {
    payGroupId: String(req.params.payGroupId),
    payCycleId: String(req.params.payCycleId),
  };
  const empIds = parseCsvParam(req.query.employeeIds);
  if (empIds.length) {
    const resolved = await resolveEmployeeKeys(empIds);
    filter.kekaEmployeeId = { $in: resolved };
  }
  const [total, rows] = await Promise.all([
    PayRegisterEntry.countDocuments(filter),
    PayRegisterEntry.find(filter).sort({ employeeNumber: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaPayRegisterRow), total, params));
});

export const listKekaPayBatches = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const filter = {
    payGroupId: String(req.params.payGroupId),
    payCycleId: String(req.params.payCycleId),
  };
  const [total, rows] = await Promise.all([
    PayBatch.countDocuments(filter),
    PayBatch.find(filter).sort({ createdAt: -1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaPayBatch), total, params));
});

export const listKekaPayBatchPaymentsFlat = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const filter: Record<string, unknown> = {};
  if (typeof req.query.payGroupId === "string" && req.query.payGroupId) filter.payGroupId = req.query.payGroupId;
  if (typeof req.query.payCycleId === "string" && req.query.payCycleId) filter.payCycleId = req.query.payCycleId;
  if (typeof req.query.payBatchId === "string" && req.query.payBatchId) filter.payBatchId = req.query.payBatchId;

  const [total, rows] = await Promise.all([
    PayBatchPayment.countDocuments(filter),
    PayBatchPayment.find(filter).sort({ employeeNumber: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaPayBatchPayment), total, params));
});

export const listKekaPayBatchPaymentsNested = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const filter = {
    payGroupId: String(req.params.payGroupId),
    payCycleId: String(req.params.payCycleId),
    payBatchId: String(req.params.payBatchId),
  };
  const [total, rows] = await Promise.all([
    PayBatchPayment.countDocuments(filter),
    PayBatchPayment.find(filter).sort({ employeeNumber: 1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaPayBatchPayment), total, params));
});

export const listKekaFnf = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>);
  const filter: Record<string, unknown> = {};
  const empIds = parseCsvParam(req.query.employeeIds);
  if (empIds.length) {
    const resolved = await resolveEmployeeKeys(empIds);
    filter.kekaEmployeeId = { $in: resolved };
  }
  const [total, rows] = await Promise.all([
    FnFSettlement.countDocuments(filter),
    FnFSettlement.find(filter).sort({ updatedAt: -1 }).skip(params.skip).limit(params.pageSize),
  ]);
  res.json(kekaPaged(req, rows.map(toKekaFnf), total, params));
});

export const getKekaEmployeeForm16 = asyncHandler(async (req, res) => {
  const empKey = String(req.params.kekaEmployeeId);
  const resolved = await resolveEmployeeKeys([empKey]);
  const filter: Record<string, unknown> = { kekaEmployeeId: { $in: resolved } };
  const fy = parseFinancialYearParam(req.query.financialYear);
  if (fy !== null) filter.financialYear = fy;

  const rows = await Form16Record.find(filter).sort({ financialYear: -1 });
  if (!rows.length) {
    throw new ApiError(404, "No Form 130 records are available.", "FORM16_NOT_FOUND");
  }

  const accept = String(req.headers.accept ?? "").toLowerCase();
  if (accept.includes("application/pdf") && !accept.includes("application/json")) {
    const ref = rows[0].partA ?? rows[0].partB;
    if (!ref) throw new ApiError(404, "No Form 130 records are available.", "FORM16_NOT_FOUND");
    const bytes = await readFile(ref);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${ref.fileName.replace(/"/g, "")}"`);
    res.send(bytes);
    return;
  }

  const origin = `${req.protocol}://${req.get("host") ?? "localhost"}`;
  res.json(kekaSingle(rows.map((r) => toKekaForm16(r, origin))));
});
