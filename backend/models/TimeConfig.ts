import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export type AccrualMode = "monthly_upfront" | "annual_fixed" | "credits_only" | "unlimited";

export interface ILeavePlan extends Document {
  externalId: string;
  name: string;
  description?: string;
  isDefault: boolean;
  types: Array<{
    leaveTypeId: string;
    configured: boolean;
    accrual: AccrualMode;
    quota: number;
    deductsAbsence: boolean;
    sandwich: boolean;
    allowHalfDay: boolean;
    allowNegative: boolean;
    requiresApproval: boolean;
    yearEnd: "reset" | "carry" | "encash";
    yearEndCap?: number | null;
  }>;
}

const leavePlanSchema = new Schema<ILeavePlan>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    name: { type: String, required: true, unique: true, trim: true },
    description: String,
    isDefault: { type: Boolean, default: false },
    types: {
      type: [
        new Schema(
          {
            leaveTypeId: { type: String, required: true },
            configured: { type: Boolean, default: false },
            accrual: { type: String, enum: ["monthly_upfront", "annual_fixed", "credits_only", "unlimited"], default: "annual_fixed" },
            quota: { type: Number, default: 0 },
            deductsAbsence: { type: Boolean, default: false },
            sandwich: { type: Boolean, default: true },
            allowHalfDay: { type: Boolean, default: true },
            allowNegative: { type: Boolean, default: false },
            requiresApproval: { type: Boolean, default: true },
            yearEnd: { type: String, enum: ["reset", "carry", "encash"], default: "reset" },
            yearEndCap: { type: Number, default: null },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true, collection: "hrms_leave_plans" }
);

export interface ILeaveCredit extends Document {
  externalId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  leaveTypeId: string;
  days: number;
  effectiveOn: string;
  expiresOn?: string;
  reason: string;
  source: "manual" | "opening" | "year_end" | "comp_off";
  createdBy?: string;
}

const leaveCreditSchema = new Schema<ILeaveCredit>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true },
    leaveTypeId: { type: String, required: true, index: true },
    days: { type: Number, required: true },
    effectiveOn: { type: String, required: true },
    expiresOn: String,
    reason: { type: String, required: true },
    source: { type: String, enum: ["manual", "opening", "year_end", "comp_off"], default: "manual" },
    createdBy: String,
  },
  { timestamps: true, collection: "hrms_leave_credits" }
);

export interface ILeaveYearEnd extends Document {
  planId?: string;
  kekaEmployeeId: string;
  leaveTypeId: string;
  year: number;
  closing: number;
  carried: number;
  encashed: number;
  lapsed: number;
  processedBy?: string;
  processedAt: Date;
}

const leaveYearEndSchema = new Schema<ILeaveYearEnd>(
  {
    planId: String,
    kekaEmployeeId: { type: String, required: true, index: true },
    leaveTypeId: { type: String, required: true },
    year: { type: Number, required: true },
    closing: { type: Number, required: true },
    carried: { type: Number, required: true },
    encashed: { type: Number, required: true },
    lapsed: { type: Number, required: true },
    processedBy: String,
    processedAt: { type: Date, default: Date.now },
  },
  { collection: "hrms_leave_year_end" }
);
leaveYearEndSchema.index({ kekaEmployeeId: 1, leaveTypeId: 1, year: 1 }, { unique: true });

export interface ITimePolicy extends Document {
  externalId: string;
  name: string;
  description?: string;
  config: Record<string, unknown>;
  isDefault: boolean;
}

const timePolicySchema = new Schema<ITimePolicy>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    name: { type: String, required: true, unique: true, trim: true },
    description: String,
    config: { type: Schema.Types.Mixed, default: {} },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true, collection: "hrms_time_policies" }
);

export type AttendanceRequestKind = "regularize" | "wfh" | "on_duty" | "partial_day" | "comp_off" | "remote";

export interface IAttendanceRequest extends Document {
  externalId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  kind: AttendanceRequestKind;
  fromDate: string;
  toDate: string;
  payload: Record<string, string | number>;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decidedBy?: string;
  decidedAt?: Date;
  decisionNote?: string;
}

const attendanceRequestSchema = new Schema<IAttendanceRequest>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true },
    kind: { type: String, enum: ["regularize", "wfh", "on_duty", "partial_day", "comp_off", "remote"], required: true },
    fromDate: { type: String, required: true },
    toDate: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    reason: { type: String, required: true },
    status: { type: String, enum: ["pending", "approved", "rejected", "cancelled"], default: "pending", index: true },
    decidedBy: String,
    decidedAt: Date,
    decisionNote: String,
  },
  { timestamps: true, collection: "hrms_attendance_requests" }
);

export const LeavePlan = mongoose.model<ILeavePlan>("LeavePlan", leavePlanSchema);
export const LeaveCredit = mongoose.model<ILeaveCredit>("LeaveCredit", leaveCreditSchema);
export const LeaveYearEnd = mongoose.model<ILeaveYearEnd>("LeaveYearEnd", leaveYearEndSchema);
export const TimePolicy = mongoose.model<ITimePolicy>("TimePolicy", timePolicySchema);
export const AttendanceRequest = mongoose.model<IAttendanceRequest>("AttendanceRequest", attendanceRequestSchema);
