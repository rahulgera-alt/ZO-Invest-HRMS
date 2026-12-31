import crypto from "crypto";
import { z } from "zod";
import { AuditLog } from "../../models/AuditLog";
import { HrisDocument } from "../../models/HrisDocument";
import { DocumentType } from "../../models/Lookups";
import { EmployeeSalary, FnFSettlement, Form16Record } from "../../models/Payroll";
import { saveFile } from "../../services/storageService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { findEmployee } from "../../utils/identity";

const financialSchema = z.object({
  panNumber: z.string().optional(),
  bankDetails: z
    .object({
      name: z.string().optional(),
      branchName: z.string().optional(),
      accountNumber: z.string().optional(),
      ifscCode: z.string().optional(),
      nameOnTheAccount: z.string().optional(),
    })
    .optional(),
  pfAccountInformation: z
    .object({
      establishmentId: z.string().optional(),
      universalAccountNumber: z.string().optional(),
      pfNumber: z.string().optional(),
      pfJoinDate: z.string().optional(),
      contributionToPf: z.boolean().optional(),
      nameOnTheAccount: z.string().optional(),
    })
    .optional(),
  esiAccountInformation: z
    .object({
      esiEstablishmentId: z.string().optional(),
      esiNumber: z.string().optional(),
      isESIEligible: z.boolean().optional(),
    })
    .optional(),
  ptDetails: z
    .object({
      state: z.string().optional(),
      registeredLocation: z.string().optional(),
    })
    .optional(),
  lwfStatus: z.boolean().optional(),
});

const moneyItemSchema = z.object({
  id: z.string().optional(),
  identifier: z.string().optional(),
  title: z.string().min(1),
  name: z.string().optional(),
  amount: z.number(),
  accountingCode: z.string().optional(),
});

const salarySchema = z.object({
  ctc: z.number().min(0),
  gross: z.number().min(0),
  netPay: z.number().optional(),
  remunerationType: z.number().default(1),
  effectiveFrom: z.string().min(4),
  earnings: z.array(moneyItemSchema).default([]),
  contributions: z.array(moneyItemSchema).default([]),
  deductions: z.array(moneyItemSchema).default([]),
  variables: z.array(moneyItemSchema).default([]),
});

const fnfSchema = z.object({
  panNumber: z.string().optional(),
  uanNumber: z.string().optional(),
  esiNumber: z.string().optional(),
  pfNumber: z.string().optional(),
  terminationType: z.string().optional(),
  terminationReason: z.string().optional(),
  resignationNote: z.string().optional(),
  terminationNoticeDate: z.string().optional(),
  lastWorkingDay: z.string().optional(),
  settlementDate: z.string().optional(),
  okToRehire: z.boolean().optional(),
  noOfPayDays: z.number().optional(),
  lossOfPayDays: z.number().optional(),
  leaveEncashmentDays: z.number().optional(),
  earnings: z.array(moneyItemSchema).default([]),
  contributions: z.array(moneyItemSchema).default([]),
  deductions: z.array(moneyItemSchema).default([]),
  netAmount: z.number().default(0),
  netRecovery: z.number().default(0),
  exitRequestStatus: z.string().default("Pending"),
  payAction: z.string().optional(),
  comments: z.string().optional(),
});

export const upsertFinancialDetails = asyncHandler(async (req, res) => {
  const emp = await findEmployee(String(req.params.id));
  const input = financialSchema.parse(req.body ?? {});
  emp.financialDetails = input;
  if (input.panNumber) emp.panNumber = input.panNumber.toUpperCase();
  await emp.save();
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "system",
    action: "FINANCIAL_DETAILS_UPDATED",
    entity: "employee",
    entityId: emp.kekaEmployeeId,
    summary: `Updated financial/statutory details for ${emp.employeeNumber}`,
  });
  res.json({ succeeded: true, data: emp.financialDetails });
});

export const upsertSalary = asyncHandler(async (req, res) => {
  const emp = await findEmployee(String(req.params.id));
  const input = salarySchema.parse(req.body ?? {});
  await EmployeeSalary.updateMany({ kekaEmployeeId: emp.kekaEmployeeId }, { $set: { isCurrent: false } });
  const salary = await EmployeeSalary.create({
    ...input,
    kekaEmployeeId: emp.kekaEmployeeId,
    employeeNumber: emp.employeeNumber,
    employmentStatus: emp.employmentStatus,
    isCurrent: true,
  });
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "system",
    action: "SALARY_UPDATED",
    entity: "salary",
    entityId: salary.externalId,
    summary: `Set salary (CTC ${input.ctc}) for ${emp.employeeNumber}`,
  });
  res.status(201).json({ succeeded: true, data: salary });
});

export const upsertFnf = asyncHandler(async (req, res) => {
  const emp = await findEmployee(String(req.params.id));
  const input = fnfSchema.parse(req.body ?? {});
  const fnf = await FnFSettlement.findOneAndUpdate(
    { kekaEmployeeId: emp.kekaEmployeeId },
    {
      ...input,
      kekaEmployeeId: emp.kekaEmployeeId,
      employeeNumber: emp.employeeNumber,
      panNumber: input.panNumber ?? emp.panNumber ?? emp.financialDetails?.panNumber,
      uanNumber: input.uanNumber ?? emp.financialDetails?.pfAccountInformation?.universalAccountNumber,
      pfNumber: input.pfNumber ?? emp.financialDetails?.pfAccountInformation?.pfNumber,
      esiNumber: input.esiNumber ?? emp.financialDetails?.esiAccountInformation?.esiNumber,
    },
    { upsert: true, returnDocument: "after" }
  );
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "system",
    action: "FNF_UPDATED",
    entity: "fnf",
    entityId: fnf.externalId,
    summary: `Updated F&F settlement for ${emp.employeeNumber}`,
  });
  res.json({ succeeded: true, data: fnf });
});

export const uploadForm16 = asyncHandler(async (req, res) => {
  const emp = await findEmployee(String(req.params.id));
  const file = req.file;
  if (!file) throw new ApiError(400, "Upload a PDF file in the 'file' field.", "MISSING_FILE");
  const fy = Number(req.body?.financialYear);
  if (!Number.isInteger(fy) || fy < 2000 || fy > 2100) {
    throw new ApiError(400, "financialYear must be a 4-digit start year (e.g. 2025 for FY2025-26).", "INVALID_FY");
  }
  const part = req.body?.part === "b" ? "partB" : "partA";
  const periodLabel = `FY${fy}-${String((fy + 1) % 100).padStart(2, "0")}`;
  const stored = await saveFile({
    folder: `form16/${emp.employeeNumber}/${periodLabel}`,
    fileName: file.originalname || `Form16_${periodLabel}_${part}.pdf`,
    mimeType: file.mimetype || "application/pdf",
    buffer: file.buffer,
  });
  const rec = await Form16Record.findOneAndUpdate(
    { kekaEmployeeId: emp.kekaEmployeeId, financialYear: fy },
    { $set: { employeeNumber: emp.employeeNumber, periodLabel, [part]: stored, uploadedBy: req.user?.email ?? "system" } },
    { upsert: true, returnDocument: "after" }
  );
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "system",
    action: "FORM16_UPLOADED",
    entity: "form16",
    entityId: rec.externalId,
    summary: `Uploaded Form 16 ${part} (${periodLabel}) for ${emp.employeeNumber}`,
  });
  res.status(201).json({ succeeded: true, data: rec });
});

export const uploadHrisDocument = asyncHandler(async (req, res) => {
  const emp = await findEmployee(String(req.params.id));
  const file = req.file;
  if (!file) throw new ApiError(400, "Upload a file in the 'file' field.", "MISSING_FILE");
  const documentTypeName = String(req.body?.documentTypeName || req.body?.title || "Document").trim();
  const title = String(req.body?.title || documentTypeName).trim();

  let docType = req.body?.documentTypeId
    ? await DocumentType.findOne({ externalId: String(req.body.documentTypeId) })
    : await DocumentType.findOne({ name: documentTypeName });
  if (!docType) docType = await DocumentType.create({ name: documentTypeName });

  const stored = await saveFile({
    folder: `hris/${emp.employeeNumber}/${docType.externalId}`,
    fileName: file.originalname || `${title}.pdf`,
    mimeType: file.mimetype || "application/pdf",
    buffer: file.buffer,
  });
  const doc = await HrisDocument.create({
    kekaEmployeeId: emp.kekaEmployeeId,
    employeeNumber: emp.employeeNumber,
    documentTypeId: docType.externalId,
    documentTypeName: docType.name,
    title,
    description: req.body?.description ? String(req.body.description) : undefined,
    attachments: [{ id: crypto.randomUUID(), fileName: stored.fileName, mimeType: stored.mimeType, size: stored.size, storage: stored }],
    uploadedBy: req.user?.email ?? "system",
  });
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "system",
    action: "DOCUMENT_UPLOADED",
    entity: "document",
    entityId: doc.externalId,
    summary: `Uploaded "${title}" (${docType.name}) for ${emp.employeeNumber}`,
  });
  res.status(201).json({ succeeded: true, data: doc });
});
