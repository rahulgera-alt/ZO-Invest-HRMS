import { z } from "zod";
import {
  PayBatch,
  PayBatchPayment,
  PayCycle,
  PayGroup,
  PayRegisterEntry,
  SalaryComponent,
  SalaryStructure,
} from "../../models/Payroll";
import { asyncHandler } from "../../utils/asyncHandler";
import { findEmployee } from "../../utils/identity";

export const createSalaryComponent = asyncHandler(async (req, res) => {
  const input = z
    .object({
      identifier: z.string().min(1),
      title: z.string().min(1),
      componentType: z.enum(["earning", "deduction", "contribution", "variable"]).default("earning"),
      accountingCode: z.string().optional(),
      taxable: z.boolean().default(true),
    })
    .parse(req.body ?? {});
  const doc = await SalaryComponent.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});

export const createSalaryStructure = asyncHandler(async (req, res) => {
  const input = z
    .object({
      title: z.string().min(1),
      description: z.string().optional(),
      components: z
        .array(z.object({ componentId: z.string(), title: z.string(), formula: z.string().optional(), percentage: z.number().optional() }))
        .default([]),
    })
    .parse(req.body ?? {});
  const doc = await SalaryStructure.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});

export const createPayGroup = asyncHandler(async (req, res) => {
  const input = z.object({ name: z.string().min(1), description: z.string().optional(), legalEntity: z.string().optional() }).parse(req.body ?? {});
  const doc = await PayGroup.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});

export const createPayCycle = asyncHandler(async (req, res) => {
  const input = z
    .object({
      payGroupId: z.string().min(1),
      month: z.string().min(4),
      cycleMonthName: z.string().min(3),
      cycleMonth: z.number().int().min(1).max(12),
      cycleYear: z.number().int().min(2000).max(2100),
      startDate: z.string().min(8),
      endDate: z.string().min(8),
      status: z.enum(["open", "processing", "finalized", "paid"]).default("paid"),
    })
    .parse(req.body ?? {});
  const doc = await PayCycle.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});

export const upsertPayRegister = asyncHandler(async (req, res) => {
  const money = z.object({ title: z.string(), name: z.string().optional(), identifier: z.string().optional(), amount: z.number() });
  const input = z
    .object({
      payGroupId: z.string().min(1),
      payCycleId: z.string().min(1),
      employeeId: z.string().min(1),
      cycleMonthName: z.string().min(3),
      cycleMonth: z.number().int().min(1).max(12),
      cycleYear: z.number().int().min(2000).max(2100),
      workingDays: z.number().default(30),
      cyclePayDays: z.number().default(30),
      lossOfPayDays: z.number().default(0),
      noOfPayDays: z.number().default(30),
      grossAmount: z.number().default(0),
      totalDeductions: z.number().default(0),
      netAmount: z.number().default(0),
      earnings: z.array(money).default([]),
      deductions: z.array(money).default([]),
      contributions: z.array(money).default([]),
      reimbursements: z.array(money).default([]),
    })
    .parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  const doc = await PayRegisterEntry.findOneAndUpdate(
    { payGroupId: input.payGroupId, payCycleId: input.payCycleId, kekaEmployeeId: emp.kekaEmployeeId },
    {
      ...input,
      kekaEmployeeId: emp.kekaEmployeeId,
      employeeNumber: emp.employeeNumber,
      panNumber: emp.panNumber ?? emp.financialDetails?.panNumber,
      bankName: emp.financialDetails?.bankDetails?.name,
      accountNumber: emp.financialDetails?.bankDetails?.accountNumber,
      ifscCode: emp.financialDetails?.bankDetails?.ifscCode,
    },
    { upsert: true, returnDocument: "after" }
  );
  res.json({ succeeded: true, data: doc });
});

export const createPayBatch = asyncHandler(async (req, res) => {
  const input = z
    .object({ payGroupId: z.string().min(1), payCycleId: z.string().min(1), name: z.string().min(1), status: z.number().default(1), totalAmount: z.number().default(0) })
    .parse(req.body ?? {});
  const doc = await PayBatch.create(input);
  res.status(201).json({ succeeded: true, data: doc });
});

export const createPayBatchPayment = asyncHandler(async (req, res) => {
  const input = z
    .object({
      payGroupId: z.string().min(1),
      payCycleId: z.string().min(1),
      payBatchId: z.string().min(1),
      employeeId: z.string().min(1),
      forPeriod: z.string().min(6),
      amount: z.number().positive(),
      salaryPaymentMode: z.string().default("BankTransfer"),
      status: z.number().default(1),
    })
    .parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  const doc = await PayBatchPayment.create({
    ...input,
    kekaEmployeeId: emp.kekaEmployeeId,
    employeeNumber: emp.employeeNumber,
    bankName: emp.financialDetails?.bankDetails?.name,
    accountNumber: emp.financialDetails?.bankDetails?.accountNumber,
    ifscCode: emp.financialDetails?.bankDetails?.ifscCode,
  });
  res.status(201).json({ succeeded: true, data: doc });
});
