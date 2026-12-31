import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export interface IMoneyComponent {
  id?: string;
  identifier?: string;
  title: string;
  name?: string;
  amount: number;
  accountingCode?: string;
}

const moneyComponentSchema = new Schema<IMoneyComponent>(
  {
    id: String,
    identifier: String,
    title: { type: String, required: true },
    name: String,
    amount: { type: Number, required: true, default: 0 },
    accountingCode: String,
  },
  { _id: false }
);

export interface ISalaryComponent extends Document {
  externalId: string;
  identifier: string;
  title: string;
  componentType: "earning" | "deduction" | "contribution" | "variable";
  accountingCode?: string;
  taxable: boolean;
  active: boolean;
}

const salaryComponentSchema = new Schema<ISalaryComponent>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    identifier: { type: String, required: true, unique: true, trim: true },
    title: { type: String, required: true, trim: true },
    componentType: { type: String, enum: ["earning", "deduction", "contribution", "variable"], default: "earning" },
    accountingCode: String,
    taxable: { type: Boolean, default: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "hrms_salary_components" }
);

export interface ISalaryStructure extends Document {
  externalId: string;
  title: string;
  description?: string;
  components: Array<{ componentId: string; title: string; formula?: string; percentage?: number }>;
  active: boolean;
}

const salaryStructureSchema = new Schema<ISalaryStructure>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    title: { type: String, required: true, unique: true, trim: true },
    description: String,
    components: {
      type: [
        new Schema(
          {
            componentId: { type: String, required: true },
            title: { type: String, required: true },
            formula: String,
            percentage: Number,
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "hrms_salary_structures" }
);

export interface IEmployeeSalary extends Document {
  externalId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  employmentStatus: 0 | 1;
  ctc: number;
  gross: number;
  netPay?: number;
  remunerationType: number; // 0 = monthly, 1 = annual (Keka convention)
  effectiveFrom: string;
  earnings: IMoneyComponent[];
  contributions: IMoneyComponent[];
  deductions: IMoneyComponent[];
  variables: IMoneyComponent[];
  isCurrent: boolean;
}

const employeeSalarySchema = new Schema<IEmployeeSalary>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true, index: true },
    employmentStatus: { type: Number, enum: [0, 1], default: 0, index: true },
    ctc: { type: Number, required: true, default: 0 },
    gross: { type: Number, required: true, default: 0 },
    netPay: Number,
    remunerationType: { type: Number, default: 1 },
    effectiveFrom: { type: String, required: true },
    earnings: { type: [moneyComponentSchema], default: [] },
    contributions: { type: [moneyComponentSchema], default: [] },
    deductions: { type: [moneyComponentSchema], default: [] },
    variables: { type: [moneyComponentSchema], default: [] },
    isCurrent: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, collection: "hrms_employee_salaries" }
);
employeeSalarySchema.index({ kekaEmployeeId: 1, effectiveFrom: -1 });

export interface IPayGroup extends Document {
  externalId: string;
  name: string;
  description?: string;
  legalEntity?: string;
  active: boolean;
}

const payGroupSchema = new Schema<IPayGroup>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    name: { type: String, required: true, unique: true, trim: true },
    description: String,
    legalEntity: String,
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "hrms_pay_groups" }
);

export interface IPayCycle extends Document {
  externalId: string;
  payGroupId: string;
  month: string; // e.g. "2026-12" or "December 2026"
  cycleMonthName: string;
  cycleMonth: number;
  cycleYear: number;
  startDate: string;
  endDate: string;
  status: "open" | "processing" | "finalized" | "paid";
}

const payCycleSchema = new Schema<IPayCycle>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    payGroupId: { type: String, required: true, index: true },
    month: { type: String, required: true },
    cycleMonthName: { type: String, required: true },
    cycleMonth: { type: Number, required: true, min: 1, max: 12 },
    cycleYear: { type: Number, required: true },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    status: { type: String, enum: ["open", "processing", "finalized", "paid"], default: "paid" },
  },
  { timestamps: true, collection: "hrms_pay_cycles" }
);
payCycleSchema.index({ payGroupId: 1, cycleYear: -1, cycleMonth: -1 }, { unique: true });

export interface IPayRegisterEntry extends Document {
  externalId: string;
  payGroupId: string;
  payCycleId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  cycleMonthName: string;
  cycleMonth: number;
  cycleYear: number;
  workingDays: number;
  cyclePayDays: number;
  lossOfPayDays: number;
  noOfPayDays: number;
  grossAmount: number;
  totalDeductions: number;
  netAmount: number;
  panNumber?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  earnings: IMoneyComponent[];
  deductions: IMoneyComponent[];
  contributions: IMoneyComponent[];
  reimbursements: IMoneyComponent[];
}

const payRegisterSchema = new Schema<IPayRegisterEntry>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    payGroupId: { type: String, required: true, index: true },
    payCycleId: { type: String, required: true, index: true },
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true, index: true },
    cycleMonthName: { type: String, required: true },
    cycleMonth: { type: Number, required: true },
    cycleYear: { type: Number, required: true },
    workingDays: { type: Number, default: 30 },
    cyclePayDays: { type: Number, default: 30 },
    lossOfPayDays: { type: Number, default: 0 },
    noOfPayDays: { type: Number, default: 30 },
    grossAmount: { type: Number, default: 0 },
    totalDeductions: { type: Number, default: 0 },
    netAmount: { type: Number, default: 0 },
    panNumber: String,
    bankName: String,
    accountNumber: String,
    ifscCode: String,
    earnings: { type: [moneyComponentSchema], default: [] },
    deductions: { type: [moneyComponentSchema], default: [] },
    contributions: { type: [moneyComponentSchema], default: [] },
    reimbursements: { type: [moneyComponentSchema], default: [] },
  },
  { timestamps: true, collection: "hrms_pay_register" }
);
payRegisterSchema.index({ payGroupId: 1, payCycleId: 1, kekaEmployeeId: 1 }, { unique: true });

export interface IPayBatch extends Document {
  externalId: string;
  payGroupId: string;
  payCycleId: string;
  name: string;
  status: number; // 0 = pending, 1 = paid
  totalAmount: number;
}

const payBatchSchema = new Schema<IPayBatch>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    payGroupId: { type: String, required: true, index: true },
    payCycleId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    status: { type: Number, default: 1 },
    totalAmount: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "hrms_pay_batches" }
);

export interface IPayBatchPayment extends Document {
  externalId: string;
  payGroupId: string;
  payCycleId: string;
  payBatchId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  forPeriod: string; // e.g. "2026-11"
  amount: number;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  salaryPaymentMode: string;
  status: number; // 1 = paid
}

const payBatchPaymentSchema = new Schema<IPayBatchPayment>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    payGroupId: { type: String, required: true, index: true },
    payCycleId: { type: String, required: true, index: true },
    payBatchId: { type: String, required: true, index: true },
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true, index: true },
    forPeriod: { type: String, required: true },
    amount: { type: Number, required: true },
    bankName: String,
    accountNumber: String,
    ifscCode: String,
    salaryPaymentMode: { type: String, default: "BankTransfer" },
    status: { type: Number, default: 1 },
  },
  { timestamps: true, collection: "hrms_pay_batch_payments" }
);

export interface IFnFSettlement extends Document {
  externalId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  panNumber?: string;
  uanNumber?: string;
  esiNumber?: string;
  pfNumber?: string;
  terminationType?: string;
  terminationReason?: string;
  resignationNote?: string;
  terminationNoticeDate?: string;
  lastWorkingDay?: string;
  settlementDate?: string;
  okToRehire?: boolean;
  noOfPayDays?: number;
  lossOfPayDays?: number;
  leaveEncashmentDays?: number;
  earnings: IMoneyComponent[];
  contributions: IMoneyComponent[];
  deductions: IMoneyComponent[];
  netAmount: number;
  netRecovery: number;
  exitRequestStatus: string;
  payAction?: string;
  comments?: string;
}

const fnfSchema = new Schema<IFnFSettlement>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kekaEmployeeId: { type: String, required: true, unique: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true, index: true },
    panNumber: String,
    uanNumber: String,
    esiNumber: String,
    pfNumber: String,
    terminationType: String,
    terminationReason: String,
    resignationNote: String,
    terminationNoticeDate: String,
    lastWorkingDay: String,
    settlementDate: String,
    okToRehire: Boolean,
    noOfPayDays: Number,
    lossOfPayDays: Number,
    leaveEncashmentDays: Number,
    earnings: { type: [moneyComponentSchema], default: [] },
    contributions: { type: [moneyComponentSchema], default: [] },
    deductions: { type: [moneyComponentSchema], default: [] },
    netAmount: { type: Number, default: 0 },
    netRecovery: { type: Number, default: 0 },
    exitRequestStatus: { type: String, default: "Pending" },
    payAction: String,
    comments: String,
  },
  { timestamps: true, collection: "hrms_fnf_settlements" }
);

export interface IStoredFileRef {
  fileId?: string;
  driver: "backblaze" | "local" | "gridfs";
  key: string;
  bucketId?: string;
  bucketName?: string;
  b2FileId?: string;
  fileName: string;
  mimeType: string;
  size: number;
  sha256: string;
  encrypted?: boolean;
  iv?: string;
  authTag?: string;
}

export const storedFileRefSchema = new Schema<IStoredFileRef>(
  {
    fileId: String,
    driver: { type: String, enum: ["backblaze", "local", "gridfs"], required: true },
    key: { type: String, required: true },
    bucketId: String,
    bucketName: String,
    b2FileId: String,
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    sha256: { type: String, required: true },
    encrypted: { type: Boolean, default: false },
    iv: String,
    authTag: String,
  },
  { _id: false }
);

export interface IForm16Record extends Document {
  externalId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  financialYear: number; // e.g., 2025 for FY2025-26
  periodLabel: string; // e.g., "FY2025-26"
  partA?: IStoredFileRef;
  partB?: IStoredFileRef;
  uploadedBy?: string;
}

const form16Schema = new Schema<IForm16Record>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true, index: true },
    financialYear: { type: Number, required: true, index: true },
    periodLabel: { type: String, required: true },
    partA: storedFileRefSchema,
    partB: storedFileRefSchema,
    uploadedBy: String,
  },
  { timestamps: true, collection: "hrms_form16_records" }
);
form16Schema.index({ kekaEmployeeId: 1, financialYear: 1 }, { unique: true });

export const SalaryComponent = mongoose.model<ISalaryComponent>("SalaryComponent", salaryComponentSchema);
export const SalaryStructure = mongoose.model<ISalaryStructure>("SalaryStructure", salaryStructureSchema);
export const EmployeeSalary = mongoose.model<IEmployeeSalary>("EmployeeSalary", employeeSalarySchema);
export const PayGroup = mongoose.model<IPayGroup>("PayGroup", payGroupSchema);
export const PayCycle = mongoose.model<IPayCycle>("PayCycle", payCycleSchema);
export const PayRegisterEntry = mongoose.model<IPayRegisterEntry>("PayRegisterEntry", payRegisterSchema);
export const PayBatch = mongoose.model<IPayBatch>("PayBatch", payBatchSchema);
export const PayBatchPayment = mongoose.model<IPayBatchPayment>("PayBatchPayment", payBatchPaymentSchema);
export const FnFSettlement = mongoose.model<IFnFSettlement>("FnFSettlement", fnfSchema);
export const Form16Record = mongoose.model<IForm16Record>("Form16Record", form16Schema);
