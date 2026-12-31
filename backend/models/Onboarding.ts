import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";
import { storedFileRefSchema, type IStoredFileRef } from "./Payroll";

export interface ICandidateDocItem {
  name: string;
  required: boolean;
  file?: IStoredFileRef;
  uploadedAt?: string;
  status: "pending" | "uploaded" | "verified" | "rejected";
  note?: string;
}

export interface ICandidate extends Document {
  externalId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  gender?: string;
  designation?: string;
  department?: string;
  location?: string;
  managerId?: string;
  employmentType: "full_time" | "intern" | "contract" | "consultant";
  joiningDate?: string;
  stage: "preboarding" | "offer_released" | "offer_accepted" | "offer_declined" | "hired" | "archived";
  offer?: { ctc: string; joiningDate: string; letter: string };
  offerReleasedAt?: Date;
  respondedAt?: Date;
  responseNote?: string;
  docs: ICandidateDocItem[];
  token: string;
  employeeId?: string;
  archiveReason?: string;
  ownerId?: string;
  jobId?: string;
  applicationId?: string;
  bgv?: { status: "not_started" | "in_progress" | "clear" | "discrepancy"; agency?: string; note?: string; updatedAt?: string; by?: string };
}

const candidateSchema = new Schema<ICandidate>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    firstName: { type: String, required: true },
    lastName: { type: String, default: "" },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: String,
    gender: String,
    designation: String,
    department: String,
    location: String,
    managerId: String,
    employmentType: { type: String, enum: ["full_time", "intern", "contract", "consultant"], default: "full_time" },
    joiningDate: String,
    stage: { type: String, enum: ["preboarding", "offer_released", "offer_accepted", "offer_declined", "hired", "archived"], default: "preboarding", index: true },
    offer: Schema.Types.Mixed,
    offerReleasedAt: Date,
    respondedAt: Date,
    responseNote: String,
    docs: {
      type: [
        new Schema(
          {
            name: String,
            required: Boolean,
            file: storedFileRefSchema,
            uploadedAt: String,
            status: { type: String, enum: ["pending", "uploaded", "verified", "rejected"], default: "pending" },
            note: String,
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    token: { type: String, required: true, unique: true, default: () => crypto.randomBytes(24).toString("base64url") },
    employeeId: String,
    archiveReason: String,
    ownerId: String,
    jobId: String,
    applicationId: String,
    bgv: Schema.Types.Mixed,
  },
  { timestamps: true, collection: "hrms_candidates" }
);

export interface IOnboardingTaskTemplate extends Document {
  externalId: string;
  title: string;
  description?: string;
  owner: "employee" | "manager" | "hr";
  stage: "before_joining" | "joining_day" | "after_joining";
  days: number;
  kind: "general" | "document";
  sort: number;
  active: boolean;
}

const onbTplSchema = new Schema<IOnboardingTaskTemplate>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    title: { type: String, required: true },
    description: String,
    owner: { type: String, enum: ["employee", "manager", "hr"], required: true },
    stage: { type: String, enum: ["before_joining", "joining_day", "after_joining"], required: true },
    days: { type: Number, default: 0 },
    kind: { type: String, enum: ["general", "document"], default: "general" },
    sort: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "hrms_onboarding_task_templates" }
);

export interface IOnboardingTask extends Document {
  externalId: string;
  kekaEmployeeId: string;
  title: string;
  description?: string;
  owner: "employee" | "manager" | "hr";
  assigneeId?: string;
  dueDate: string;
  kind: "general" | "document";
  file?: IStoredFileRef;
  status: "not_started" | "in_progress" | "done";
  note?: string;
  completedBy?: string;
  completedAt?: Date;
  sort: number;
}

const onbTaskSchema = new Schema<IOnboardingTask>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kekaEmployeeId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    description: String,
    owner: { type: String, enum: ["employee", "manager", "hr"], required: true },
    assigneeId: String,
    dueDate: { type: String, required: true },
    kind: { type: String, enum: ["general", "document"], default: "general" },
    file: storedFileRefSchema,
    status: { type: String, enum: ["not_started", "in_progress", "done"], default: "not_started" },
    note: String,
    completedBy: String,
    completedAt: Date,
    sort: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "hrms_onboarding_tasks" }
);

export const Candidate = mongoose.model<ICandidate>("Candidate", candidateSchema);
export const OnboardingTaskTemplate = mongoose.model<IOnboardingTaskTemplate>("OnboardingTaskTemplate", onbTplSchema);
export const OnboardingTask = mongoose.model<IOnboardingTask>("OnboardingTask", onbTaskSchema);
