import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export interface IDepartment extends Document {
  externalId: string;
  name: string;
  code?: string;
  parentId?: string | null;
  active: boolean;
}

const departmentSchema = new Schema<IDepartment>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    name: { type: String, required: true, unique: true, trim: true },
    code: { type: String, trim: true },
    parentId: { type: String, default: null },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "hrms_departments" }
);

export interface ILocation extends Document {
  externalId: string;
  name: string;
  city?: string;
  state?: string;
  countryCode: string;
  active: boolean;
}

const locationSchema = new Schema<ILocation>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    name: { type: String, required: true, unique: true, trim: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    countryCode: { type: String, default: "IN" },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "hrms_locations" }
);

export interface INoticePeriod extends Document {
  externalId: string;
  title: string;
  durationInDays: number;
  description?: string;
  active: boolean;
}

const noticePeriodSchema = new Schema<INoticePeriod>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    title: { type: String, required: true, trim: true },
    durationInDays: { type: Number, required: true, min: 0 },
    description: { type: String },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "hrms_notice_periods" }
);

export interface IExitReason extends Document {
  externalId: string;
  name: string;
  exitType: number; // 0 = voluntary, 1 = involuntary (aligned with Keka)
  active: boolean;
}

const exitReasonSchema = new Schema<IExitReason>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    name: { type: String, required: true, trim: true },
    exitType: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "hrms_exit_reasons" }
);

export interface ILeaveType extends Document {
  externalId: string;
  name: string;
  identifier: string;
  description?: string;
  isPaid: boolean;
  isActive: boolean;
  kind?: string;
  accrual?: "monthly_upfront" | "annual_fixed" | "credits_only" | "unlimited";
  quota?: string;
  deductsAbsence?: boolean;
  sandwich?: boolean;
  allowHalfDay?: boolean;
  allowNegative?: boolean;
  requiresApproval?: boolean;
  policy?: string | null;
  sort?: number;
}

const leaveTypeSchema = new Schema<ILeaveType>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    name: { type: String, required: true, trim: true },
    identifier: { type: String, required: true, unique: true, uppercase: true, trim: true },
    description: { type: String },
    isPaid: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
    kind: { type: String, default: "regular" },
    accrual: { type: String, enum: ["monthly_upfront", "annual_fixed", "credits_only", "unlimited"], default: "annual_fixed" },
    quota: { type: String, default: "0" },
    deductsAbsence: { type: Boolean, default: false },
    sandwich: { type: Boolean, default: true },
    allowHalfDay: { type: Boolean, default: true },
    allowNegative: { type: Boolean, default: false },
    requiresApproval: { type: Boolean, default: true },
    policy: { type: String, default: null },
    sort: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "hrms_leave_types" }
);

export interface IDocumentType extends Document {
  externalId: string;
  name: string;
  description?: string;
  active: boolean;
}

const documentTypeSchema = new Schema<IDocumentType>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "hrms_document_types" }
);

export const Department = mongoose.model<IDepartment>("Department", departmentSchema);
export const Location = mongoose.model<ILocation>("Location", locationSchema);
export const NoticePeriod = mongoose.model<INoticePeriod>("NoticePeriod", noticePeriodSchema);
export const ExitReason = mongoose.model<IExitReason>("ExitReason", exitReasonSchema);
export const LeaveType = mongoose.model<ILeaveType>("LeaveType", leaveTypeSchema);
export const DocumentType = mongoose.model<IDocumentType>("DocumentType", documentTypeSchema);
