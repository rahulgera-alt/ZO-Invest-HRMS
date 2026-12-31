import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";
import { storedFileRefSchema, type IStoredFileRef } from "./Payroll";

export interface IRequisition extends Document {
  externalId: string;
  title: string;
  department?: string;
  location?: string;
  employmentType: "full_time" | "intern" | "contract" | "consultant";
  openings: number;
  budgetMin?: number;
  budgetMax?: number;
  dueDate: string;
  kind: "new" | "backfill";
  replacingId?: string;
  justification?: string;
  hiringManagerId?: string;
  requestedBy: string;
  status: "pending" | "approved" | "rejected" | "filled" | "closed";
  decidedBy?: string;
  decidedAt?: Date;
  decisionNote?: string;
}

const reqSchema = new Schema<IRequisition>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    title: { type: String, required: true },
    department: String,
    location: String,
    employmentType: { type: String, enum: ["full_time", "intern", "contract", "consultant"], default: "full_time" },
    openings: { type: Number, default: 1 },
    budgetMin: Number,
    budgetMax: Number,
    dueDate: { type: String, required: true },
    kind: { type: String, enum: ["new", "backfill"], default: "new" },
    replacingId: String,
    justification: String,
    hiringManagerId: String,
    requestedBy: { type: String, required: true },
    status: { type: String, enum: ["pending", "approved", "rejected", "filled", "closed"], default: "pending", index: true },
    decidedBy: String,
    decidedAt: Date,
    decisionNote: String,
  },
  { timestamps: true, collection: "hrms_requisitions" }
);

export interface IJob extends Document {
  externalId: string;
  code: string;
  title: string;
  requisitionId?: string;
  department?: string;
  location?: string;
  employmentType: "full_time" | "intern" | "contract" | "consultant";
  openings: number;
  targetDate?: string;
  experience?: string;
  salaryRange?: string;
  description: string;
  stages: string[];
  scorecard: string[];
  hiringManagerId?: string;
  recruiterId?: string;
  team: string[];
  visibility: "online" | "offline" | "confidential";
  internal: boolean;
  priority: boolean;
  status: "open" | "on_hold" | "closed" | "filled";
  createdBy?: string;
}

const jobSchema = new Schema<IJob>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    code: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    requisitionId: String,
    department: String,
    location: String,
    employmentType: { type: String, enum: ["full_time", "intern", "contract", "consultant"], default: "full_time" },
    openings: { type: Number, default: 1 },
    targetDate: String,
    experience: String,
    salaryRange: String,
    description: { type: String, default: "" },
    stages: { type: [String], default: ["Sourced", "Screening", "Test", "Face to face Interview", "HR Round"] },
    scorecard: { type: [String], default: ["Role knowledge", "Problem solving", "Communication", "Culture fit"] },
    hiringManagerId: String,
    recruiterId: String,
    team: { type: [String], default: [] },
    visibility: { type: String, enum: ["online", "offline", "confidential"], default: "offline" },
    internal: { type: Boolean, default: true },
    priority: { type: Boolean, default: false },
    status: { type: String, enum: ["open", "on_hold", "closed", "filled"], default: "open", index: true },
    createdBy: String,
  },
  { timestamps: true, collection: "hrms_jobs" }
);

export interface IApplication extends Document {
  externalId: string;
  jobId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  currentCompany?: string;
  currentTitle?: string;
  experienceYears?: string;
  currentCtc?: string;
  expectedCtc?: string;
  noticeDays?: number;
  linkedin?: string;
  resume?: IStoredFileRef;
  source: string;
  referredBy?: string;
  stage: string;
  stageAt: Date;
  archiveReason?: string;
  talentPool: boolean;
  tags: string[];
  consentAt?: Date;
  candidateId?: string;
  hiredAt?: Date;
  ownerId?: string;
}

const appSchema = new Schema<IApplication>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    jobId: { type: String, required: true, index: true },
    firstName: { type: String, required: true },
    lastName: { type: String, default: "" },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    phone: String,
    currentCompany: String,
    currentTitle: String,
    experienceYears: String,
    currentCtc: String,
    expectedCtc: String,
    noticeDays: Number,
    linkedin: String,
    resume: storedFileRefSchema,
    source: { type: String, default: "Added by recruiter" },
    referredBy: String,
    stage: { type: String, required: true, index: true },
    stageAt: { type: Date, default: Date.now },
    archiveReason: String,
    talentPool: { type: Boolean, default: false },
    tags: { type: [String], default: [] },
    consentAt: Date,
    candidateId: String,
    hiredAt: Date,
    ownerId: String,
  },
  { timestamps: true, collection: "hrms_applications" }
);

export interface IInterview extends Document {
  externalId: string;
  applicationId: string;
  stage: string;
  startsAt: Date;
  minutes: number;
  mode: "video" | "in_person" | "phone";
  where?: string;
  interviewerIds: string[];
  status: "scheduled" | "done" | "cancelled" | "no_show";
  createdBy: string;
}

const interviewSchema = new Schema<IInterview>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    applicationId: { type: String, required: true, index: true },
    stage: { type: String, required: true },
    startsAt: { type: Date, required: true, index: true },
    minutes: { type: Number, default: 45 },
    mode: { type: String, enum: ["video", "in_person", "phone"], default: "video" },
    where: String,
    interviewerIds: { type: [String], default: [] },
    status: { type: String, enum: ["scheduled", "done", "cancelled", "no_show"], default: "scheduled" },
    createdBy: { type: String, required: true },
  },
  { timestamps: true, collection: "hrms_interviews" }
);

export interface IScorecard extends Document {
  externalId: string;
  interviewId: string;
  applicationId: string;
  interviewerId: string;
  ratings: Record<string, number>;
  recommendation: "strong_yes" | "yes" | "no" | "strong_no";
  notes?: string;
  submittedAt: Date;
}

const scorecardSchema = new Schema<IScorecard>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    interviewId: { type: String, required: true },
    applicationId: { type: String, required: true, index: true },
    interviewerId: { type: String, required: true },
    ratings: { type: Schema.Types.Mixed, default: {} },
    recommendation: { type: String, enum: ["strong_yes", "yes", "no", "strong_no"], required: true },
    notes: String,
    submittedAt: { type: Date, default: Date.now },
  },
  { collection: "hrms_scorecards" }
);
scorecardSchema.index({ interviewId: 1, interviewerId: 1 }, { unique: true });

export const Requisition = mongoose.model<IRequisition>("Requisition", reqSchema);
export const Job = mongoose.model<IJob>("Job", jobSchema);
export const Application = mongoose.model<IApplication>("Application", appSchema);
export const Interview = mongoose.model<IInterview>("Interview", interviewSchema);
export const Scorecard = mongoose.model<IScorecard>("Scorecard", scorecardSchema);
