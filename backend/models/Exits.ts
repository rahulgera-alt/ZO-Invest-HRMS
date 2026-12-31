import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export interface IExitReviewer {
  level: number;
  who: "manager" | "hr";
  assigneeId?: string | null;
  status: "waiting" | "pending" | "accepted" | "skipped";
  by?: string;
  at?: string;
  note?: string;
}

export interface IExit extends Document {
  externalId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  type: "resignation" | "termination";
  status: "under_review" | "in_progress" | "exited" | "retained" | "withdrawn";
  requestedBy?: string;
  reason: string;
  comment?: string;
  noticeDate: string;
  noticeDays: number;
  policyLwd: string;
  preferredLwd?: string;
  lastWorkingDay: string;
  reviewers: IExitReviewer[];
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  rehire: "yes" | "no" | "undecided";
  surveyRequired: boolean;
  survey?: Record<string, string>;
  surveyAt?: Date;
  priorStatus: string;
  fnfStatus: "pending" | "settled";
  fnfSettledOn?: string;
  fnfNote?: string;
  closedAt?: Date;
  closedBy?: string;
  closeNote?: string;
  createdAt: Date;
}

const exitSchema = new Schema<IExit>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true },
    type: { type: String, enum: ["resignation", "termination"], required: true },
    status: { type: String, enum: ["under_review", "in_progress", "exited", "retained", "withdrawn"], default: "under_review", index: true },
    requestedBy: String,
    reason: { type: String, required: true },
    comment: String,
    noticeDate: { type: String, required: true },
    noticeDays: { type: Number, required: true },
    policyLwd: { type: String, required: true },
    preferredLwd: String,
    lastWorkingDay: { type: String, required: true },
    reviewers: { type: [Schema.Types.Mixed] as unknown as IExitReviewer[], default: [] },
    reviewNote: String,
    reviewedBy: String,
    reviewedAt: Date,
    rehire: { type: String, enum: ["yes", "no", "undecided"], default: "undecided" },
    surveyRequired: { type: Boolean, default: false },
    survey: Schema.Types.Mixed,
    surveyAt: Date,
    priorStatus: { type: String, default: "active" },
    fnfStatus: { type: String, enum: ["pending", "settled"], default: "pending" },
    fnfSettledOn: String,
    fnfNote: String,
    closedAt: Date,
    closedBy: String,
    closeNote: String,
  },
  { timestamps: true, collection: "hrms_exits" }
);

export interface IExitTaskTemplate extends Document {
  externalId: string;
  title: string;
  description?: string;
  owner: "employee" | "manager" | "hr";
  daysBefore: number;
  sort: number;
  active: boolean;
}

const exitTaskTemplateSchema = new Schema<IExitTaskTemplate>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    title: { type: String, required: true },
    description: String,
    owner: { type: String, enum: ["employee", "manager", "hr"], required: true },
    daysBefore: { type: Number, default: 0 },
    sort: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "hrms_exit_task_templates" }
);

export interface IExitTask extends Document {
  externalId: string;
  exitId: string;
  title: string;
  description?: string;
  owner: "employee" | "manager" | "hr";
  assigneeId?: string;
  dueDate: string;
  status: "not_started" | "in_progress" | "done";
  note?: string;
  completedBy?: string;
  completedAt?: Date;
  sort: number;
}

const exitTaskSchema = new Schema<IExitTask>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    exitId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    description: String,
    owner: { type: String, enum: ["employee", "manager", "hr"], required: true },
    assigneeId: String,
    dueDate: { type: String, required: true },
    status: { type: String, enum: ["not_started", "in_progress", "done"], default: "not_started" },
    note: String,
    completedBy: String,
    completedAt: Date,
    sort: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "hrms_exit_tasks" }
);

export const ExitRecord = mongoose.model<IExit>("ExitRecord", exitSchema);
export const ExitTaskTemplate = mongoose.model<IExitTaskTemplate>("ExitTaskTemplate", exitTaskTemplateSchema);
export const ExitTask = mongoose.model<IExitTask>("ExitTask", exitTaskSchema);
