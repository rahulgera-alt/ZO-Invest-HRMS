import { env } from "../config/env";
import type { IEmployee } from "../models/Employee";
import type { IHrisDocument } from "../models/HrisDocument";
import type { ILeaveBalance, ILeaveRequest } from "../models/Leave";
import type { IExitReason, ILeaveType, INoticePeriod, IDocumentType } from "../models/Lookups";
import type {
  IEmployeeSalary,
  IFnFSettlement,
  IForm16Record,
  IPayBatch,
  IPayBatchPayment,
  IPayCycle,
  IPayGroup,
  IPayRegisterEntry,
  ISalaryComponent,
  ISalaryStructure,
} from "../models/Payroll";
import { signDownloadToken } from "../utils/crypto";

function baseUrl(reqOrigin?: string): string {
  return (reqOrigin || env.publicBaseUrl).replace(/\/+$/, "");
}

export function toKekaEmployee(e: IEmployee) {
  const mappedExitType =
    e.exitType === 0 || e.exitType === "0"
      ? "Resignation"
      : e.exitType === 1 || e.exitType === "1" || e.exitType === 2 || e.exitType === "2"
        ? "Termination"
        : (e.exitType ?? null);
  const reportsTo = e.reportsTo
    ? {
        id: e.reportsTo.id ?? null,
        employeeNumber: e.reportsTo.employeeNumber ?? null,
        firstName: e.reportsTo.firstName ?? null,
        lastName: e.reportsTo.lastName ?? null,
        displayName: e.reportsTo.displayName ?? null,
        fullName:
          e.reportsTo.displayName ||
          [e.reportsTo.firstName, e.reportsTo.lastName].filter(Boolean).join(" ") ||
          null,
        email: e.reportsTo.email ?? null,
      }
    : null;

  return {
    id: e.kekaEmployeeId,
    employeeNumber: e.employeeNumber,
    firstName: e.firstName,
    middleName: e.middleName ?? null,
    lastName: e.lastName ?? "",
    displayName: e.displayName,
    email: e.email ?? null,
    personalEmail: e.personalEmail ?? null,
    mobilePhone: e.mobilePhone ?? null,
    workPhone: e.workPhone ?? null,
    homePhone: e.homePhone ?? null,
    dateOfBirth: e.dateOfBirth ?? null,
    gender: e.gender ?? null,
    panNumber: e.panNumber ?? e.financialDetails?.panNumber ?? null,
    permanentAddress: e.permanentAddress ?? null,
    currentAddress: e.currentAddress ?? null,
    department: e.department ? { title: e.department, name: e.department } : null,
    jobTitle: e.designation ? { title: e.designation, name: e.designation } : null,
    businessUnit: e.businessUnit ? { title: e.businessUnit, name: e.businessUnit } : null,
    location: e.location ? { title: e.location, name: e.location } : null,
    city: e.city ?? null,
    countryCode: e.countryCode ?? "IN",
    groups: e.groups?.length
      ? e.groups
      : [
          ...(e.businessUnit ? [{ groupType: 1, title: e.businessUnit }] : []),
          ...(e.department ? [{ groupType: 2, title: e.department }] : []),
          ...(e.location ? [{ groupType: 3, title: e.location }] : []),
        ],
    joiningDate: e.joiningDate ?? null,
    resignationSubmittedDate: e.resignationSubmittedDate ?? null,
    exitDate: e.exitDate ?? null,
    exitType: mappedExitType,
    exitReason: e.exitReason ?? null,
    noticePeriodDays: e.noticePeriodDays ?? null,
    employmentStatus: e.employmentStatus, // 0 = Working, 1 = Relieved
    inProbation: Boolean(e.inProbation),
    reportsTo,
  };
}

export function toKekaFinancialDetails(e: IEmployee) {
  const f = e.financialDetails ?? {};
  return {
    employeeId: e.kekaEmployeeId,
    employeeNumber: e.employeeNumber,
    panNumber: f.panNumber ?? e.panNumber ?? null,
    bankDetails: f.bankDetails ?? null,
    pfAccountInformation: f.pfAccountInformation ?? null,
    esiAccountInformation: f.esiAccountInformation ?? null,
    ptDetails: f.ptDetails ?? null,
    lwfStatus: f.lwfStatus ?? false,
  };
}

export function toKekaNoticePeriod(np: INoticePeriod) {
  return {
    id: np.externalId,
    title: np.title,
    durationInDays: np.durationInDays,
    noticePeriodDays: np.durationInDays,
    description: np.description ?? null,
  };
}

export function toKekaExitReason(er: IExitReason) {
  return {
    id: er.externalId,
    name: er.name,
    exitType: er.exitType,
  };
}

export function toKekaDocumentType(dt: IDocumentType) {
  return {
    id: dt.externalId,
    name: dt.name,
    description: dt.description ?? null,
  };
}

export function toKekaHrisDocument(doc: IHrisDocument, origin?: string) {
  const base = baseUrl(origin);
  return {
    id: doc.externalId,
    employeeId: doc.kekaEmployeeId,
    employeeNumber: doc.employeeNumber,
    documentTypeId: doc.documentTypeId,
    documentTypeName: doc.documentTypeName,
    title: doc.title,
    description: doc.description ?? null,
    fields: doc.fields ?? null,
    attachments: doc.attachments.map((att) => {
      const token = signDownloadToken({
        kind: "hris_attachment",
        docId: doc.externalId,
        attachmentId: att.id,
      });
      return {
        id: att.id,
        fileName: att.fileName,
        mimeType: att.mimeType,
        size: att.size,
        fileURL: `${base}/api/v1/files/signed?token=${encodeURIComponent(token)}`,
      };
    }),
  };
}

export function toKekaSalaryComponent(c: ISalaryComponent) {
  return {
    id: c.externalId,
    identifier: c.identifier,
    title: c.title,
    componentType: c.componentType,
    accountingCode: c.accountingCode ?? null,
    taxable: c.taxable,
  };
}

export function toKekaSalaryStructure(s: ISalaryStructure) {
  return {
    id: s.externalId,
    title: s.title,
    description: s.description ?? null,
    components: s.components,
  };
}

export function toKekaEmployeeSalary(s: IEmployeeSalary) {
  return {
    id: s.externalId,
    identifier: s.externalId,
    employeeId: s.kekaEmployeeId,
    employeeNumber: s.employeeNumber,
    ctc: s.ctc,
    gross: s.gross,
    netPay: s.netPay ?? null,
    remunerationType: s.remunerationType,
    effectiveFrom: s.effectiveFrom,
    earnings: s.earnings,
    contributions: s.contributions,
    deductions: s.deductions,
    variables: s.variables,
  };
}

export function toKekaPayGroup(pg: IPayGroup) {
  return {
    id: pg.externalId,
    identifier: pg.externalId,
    name: pg.name,
    description: pg.description ?? null,
    legalEntity: pg.legalEntity ?? null,
  };
}

export function toKekaPayCycle(pc: IPayCycle) {
  return {
    id: pc.externalId,
    identifier: pc.externalId,
    payGroupId: pc.payGroupId,
    month: pc.month,
    cycleMonthName: pc.cycleMonthName,
    cycleMonth: pc.cycleMonth,
    cycleYear: pc.cycleYear,
    startDate: pc.startDate,
    endDate: pc.endDate,
    status: pc.status,
  };
}

export function toKekaPayRegisterRow(r: IPayRegisterEntry) {
  return {
    id: r.externalId,
    employeeId: r.kekaEmployeeId,
    employeeNumber: r.employeeNumber,
    cycleMonthName: r.cycleMonthName,
    cycleMonth: r.cycleMonth,
    cycleYear: r.cycleYear,
    workingDays: r.workingDays,
    cyclePayDays: r.cyclePayDays,
    lossOfPayDays: r.lossOfPayDays,
    noOfPayDays: r.noOfPayDays,
    grossAmount: r.grossAmount,
    totalDeductions: r.totalDeductions,
    netAmount: r.netAmount,
    panNumber: r.panNumber ?? null,
    bankName: r.bankName ?? null,
    accountNumber: r.accountNumber ?? null,
    ifscCode: r.ifscCode ?? null,
    earnings: r.earnings,
    deductions: r.deductions,
    contributions: r.contributions,
    reimbursements: r.reimbursements,
  };
}

export function toKekaPayBatch(b: IPayBatch) {
  return {
    id: b.externalId,
    payGroupId: b.payGroupId,
    payCycleId: b.payCycleId,
    name: b.name,
    status: b.status,
    totalAmount: b.totalAmount,
  };
}

export function toKekaPayBatchPayment(p: IPayBatchPayment) {
  return {
    id: p.externalId,
    payGroupId: p.payGroupId,
    payCycleId: p.payCycleId,
    payBatchId: p.payBatchId,
    employeeId: p.kekaEmployeeId,
    employeeNumber: p.employeeNumber,
    forPeriod: p.forPeriod,
    amount: p.amount,
    bankName: p.bankName ?? null,
    accountNumber: p.accountNumber ?? null,
    ifscCode: p.ifscCode ?? null,
    salaryPaymentMode: p.salaryPaymentMode,
    status: p.status,
  };
}

export function toKekaFnf(f: IFnFSettlement) {
  return {
    id: f.externalId,
    employeeId: f.kekaEmployeeId,
    employeeNumber: f.employeeNumber,
    panNumber: f.panNumber ?? null,
    uanNumber: f.uanNumber ?? null,
    esiNumber: f.esiNumber ?? null,
    pfNumber: f.pfNumber ?? null,
    terminationType: f.terminationType ?? null,
    terminationReason: f.terminationReason ?? null,
    resignationNote: f.resignationNote ?? null,
    terminationNoticeDate: f.terminationNoticeDate ?? null,
    lastWorkingDay: f.lastWorkingDay ?? null,
    settlementDate: f.settlementDate ?? null,
    okToRehire: f.okToRehire ?? null,
    noOfPayDays: f.noOfPayDays ?? null,
    lossOfPayDays: f.lossOfPayDays ?? null,
    leaveEncashmentDays: f.leaveEncashmentDays ?? null,
    earnings: f.earnings,
    contributions: f.contributions,
    deductions: f.deductions,
    netAmount: f.netAmount,
    netRecovery: f.netRecovery,
    exitRequestStatus: f.exitRequestStatus,
    status: f.exitRequestStatus,
    payAction: f.payAction ?? null,
    comments: f.comments ?? null,
  };
}

export function toKekaForm16(rec: IForm16Record, origin?: string) {
  const base = baseUrl(origin);
  const urlA = rec.partA
    ? `${base}/api/v1/files/signed?token=${encodeURIComponent(signDownloadToken({ kind: "form16", docId: rec.externalId, part: "a" }))}`
    : null;
  const urlB = rec.partB
    ? `${base}/api/v1/files/signed?token=${encodeURIComponent(signDownloadToken({ kind: "form16", docId: rec.externalId, part: "b" }))}`
    : null;
  return {
    id: rec.externalId,
    employeeId: rec.kekaEmployeeId,
    employeeNumber: rec.employeeNumber,
    financialYear: rec.periodLabel,
    fileName: rec.partA?.fileName ?? rec.partB?.fileName ?? `Form16_${rec.periodLabel}.pdf`,
    fileURL: urlA ?? urlB,
    fileURLPartA: urlA,
    fileURLPartB: urlB,
  };
}

export function toKekaLeaveType(lt: ILeaveType) {
  return {
    id: lt.externalId,
    identifier: lt.identifier,
    name: lt.name,
    description: lt.description ?? null,
    isPaid: lt.isPaid,
    isActive: lt.isActive,
  };
}

export function toKekaLeaveBalance(lb: ILeaveBalance) {
  return {
    employeeId: lb.kekaEmployeeId,
    employeeNumber: lb.employeeNumber,
    leaveTypeId: lb.leaveTypeId,
    leaveTypeName: lb.leaveTypeName,
    year: lb.year,
    openingBalance: lb.openingBalance,
    accruedAmount: lb.accruedAmount,
    consumedAmount: lb.consumedAmount,
    availableBalance: lb.availableBalance,
    pendingAmount: lb.pendingAmount,
  };
}

export function toKekaLeaveRequest(lr: ILeaveRequest) {
  return {
    id: lr.externalId,
    employeeId: lr.kekaEmployeeId,
    employeeNumber: lr.employeeNumber,
    leaveTypeId: lr.leaveTypeId,
    leaveTypeName: lr.leaveTypeName,
    fromDate: lr.fromDate,
    toDate: lr.toDate,
    fromSession: lr.fromSession,
    toSession: lr.toSession,
    numberOfDays: lr.numberOfDays,
    isUnpaid: lr.isUnpaid,
    status: lr.status,
    note: lr.note ?? null,
  };
}
