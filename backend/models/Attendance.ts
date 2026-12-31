import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export interface IAttendanceDay extends Document {
  externalId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  date: string; // YYYY-MM-DD
  status: "present" | "absent" | "wfh" | "on_duty" | "holiday" | "weekly_off" | "leave" | "half_day";
  firstIn?: string; // HH:mm:ss
  lastOut?: string; // HH:mm:ss
  punches: Array<[string, "IN" | "OUT", string]>;
  remark?: string;
  workedMinutes: number;
  late: boolean;
  source: "web" | "cosec" | "regularization" | "manual" | "sheet" | "regularized" | "request";
  locked: boolean;
  note?: string;
  updatedById?: string | null;
}

const attendanceDaySchema = new Schema<IAttendanceDay>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true, index: true },
    date: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["present", "absent", "wfh", "on_duty", "holiday", "weekly_off", "leave", "half_day"],
      default: "present",
    },
    firstIn: String,
    lastOut: String,
    punches: { type: [Schema.Types.Mixed] as unknown as Array<[string, "IN" | "OUT", string]>, default: [] },
    remark: String,
    workedMinutes: { type: Number, default: 0 },
    late: { type: Boolean, default: false },
    source: { type: String, enum: ["web", "cosec", "regularization", "manual", "sheet", "regularized", "request"], default: "manual" },
    locked: { type: Boolean, default: false },
    note: String,
    updatedById: { type: String, default: null },
  },
  { timestamps: true, collection: "hrms_attendance_days" }
);
attendanceDaySchema.index({ kekaEmployeeId: 1, date: 1 }, { unique: true });

export const AttendanceDay = mongoose.model<IAttendanceDay>("AttendanceDay", attendanceDaySchema);
