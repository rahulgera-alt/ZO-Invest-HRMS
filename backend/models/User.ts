import mongoose, { Schema, type Document } from "mongoose";

export type UserRole = "employee" | "hr" | "admin";

export interface IUser extends Document {
  employeeId?: mongoose.Types.ObjectId;
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
  active: boolean;
  failedCount: number;
  lockedUntil?: Date;
  otpHash?: string;
  otpExpiresAt?: Date;
  otpAttempts: number;
  otpLockedUntil?: Date;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    employeeId: { type: Schema.Types.ObjectId, ref: "Employee", index: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ["employee", "hr", "admin"], default: "employee", index: true },
    active: { type: Boolean, default: true },
    failedCount: { type: Number, default: 0 },
    lockedUntil: { type: Date },
    otpHash: { type: String },
    otpExpiresAt: { type: Date },
    otpAttempts: { type: Number, default: 0 },
    otpLockedUntil: { type: Date },
    lastLoginAt: { type: Date },
  },
  { timestamps: true, collection: "hrms_users" }
);

export const User = mongoose.model<IUser>("User", userSchema);
