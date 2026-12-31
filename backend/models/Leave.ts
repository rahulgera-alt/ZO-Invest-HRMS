import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export interface ILeaveBalance extends Document {
  kekaEmployeeId: string;
  employeeNumber: string;
  leaveTypeId: string;
  leaveTypeName: string;
  year: number;
  openingBalance: number;
  accruedAmount: number;
  consumedAmount: number;
  availableBalance: number;
  pendingAmount: number;
}

const leaveBalanceSchema = new Schema<ILeaveBalance>(
  {
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true, index: true },
    leaveTypeId: { type: String, required: true, index: true },
    leaveTypeName: { type: String, required: true },
    year: { type: Number, required: true, default: () => new Date().getUTCFullYear() },
    openingBalance: { type: Number, default: 0 },
    accruedAmount: { type: Number, default: 0 },
    consumedAmount: { type: Number, default: 0 },
    availableBalance: { type: Number, default: 0 },
    pendingAmount: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "hrms_leave_balances" }
);
leaveBalanceSchema.index({ kekaEmployeeId: 1, leaveTypeId: 1, year: 1 }, { unique: true });

export interface ILeaveRequest extends Document {
  externalId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  leaveTypeId: string;
  leaveTypeName: string;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  fromSession: number;
  toSession: number;
  fromSessionLabel?: string;
  toSessionLabel?: string;
  numberOfDays: number;
  dates?: Array<{ date: string; portion: number; half: "" | "First Half" | "Second Half"; off: "" | "Weekly off" | "Holiday" }>;
  isUnpaid: boolean;
  status: "recorded" | "pending" | "approved" | "rejected" | "cancelled";
  note?: string;
  createdById?: string | null;
  decisionNote?: string;
  decidedBy?: string;
  decidedById?: string | null;
  decidedAt?: Date;
  cancelledById?: string | null;
  cancelledAt?: Date;
  cancelNote?: string;
  legacyId?: string | null;
}

const leaveRequestSchema = new Schema<ILeaveRequest>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true, index: true },
    leaveTypeId: { type: String, required: true },
    leaveTypeName: { type: String, required: true },
    fromDate: { type: String, required: true, index: true },
    toDate: { type: String, required: true, index: true },
    fromSession: { type: Number, default: 0 },
    toSession: { type: Number, default: 0 },
    fromSessionLabel: { type: String, default: "First Half" },
    toSessionLabel: { type: String, default: "Second Half" },
    numberOfDays: { type: Number, required: true },
    dates: { type: [Schema.Types.Mixed] as unknown as Array<{ date: string; portion: number; half: "" | "First Half" | "Second Half"; off: "" | "Weekly off" | "Holiday" }>, default: [] },
    isUnpaid: { type: Boolean, default: false },
    status: { type: String, enum: ["recorded", "pending", "approved", "rejected", "cancelled"], default: "pending", index: true },
    note: { type: String },
    createdById: { type: String, default: null },
    decisionNote: { type: String },
    decidedBy: { type: String },
    decidedById: { type: String, default: null },
    decidedAt: { type: Date },
    cancelledById: { type: String, default: null },
    cancelledAt: { type: Date },
    cancelNote: { type: String },
    legacyId: { type: String, default: null },
  },
  { timestamps: true, collection: "hrms_leave_requests" }
);

export const LeaveBalance = mongoose.model<ILeaveBalance>("LeaveBalance", leaveBalanceSchema);
export const LeaveRequest = mongoose.model<ILeaveRequest>("LeaveRequest", leaveRequestSchema);
