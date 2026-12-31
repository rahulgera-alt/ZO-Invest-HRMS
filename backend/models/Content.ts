import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";
import { storedFileRefSchema, type IStoredFileRef } from "./Payroll";

export interface IQuickLink extends Document {
  externalId: string;
  title: string;
  kind: "link" | "form" | "file";
  url?: string;
  file?: IStoredFileRef;
  sort: number;
  active: boolean;
  createdBy?: string;
}

const quickLinkSchema = new Schema<IQuickLink>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    title: { type: String, required: true, trim: true },
    kind: { type: String, enum: ["link", "form", "file"], required: true },
    url: String,
    file: storedFileRefSchema,
    sort: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    createdBy: String,
  },
  { timestamps: true, collection: "hrms_quick_links" }
);

export interface IPost extends Document {
  externalId: string;
  kind: "post" | "poll" | "praise" | "announcement";
  authorId: string;
  authorName: string;
  department?: string;
  body: string;
  payload: { options?: string[]; closesOn?: string; to?: string[]; badge?: string; title?: string };
  likes: string[]; // kekaEmployeeIds / userIds
  votes: Array<{ userId: string; option: number }>;
  comments: Array<{ id: string; authorId: string; authorName: string; body: string; at: Date }>;
  expiresOn?: string;
  deletedAt?: Date;
  createdAt: Date;
}

const postSchema = new Schema<IPost>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kind: { type: String, enum: ["post", "poll", "praise", "announcement"], required: true },
    authorId: { type: String, required: true },
    authorName: { type: String, required: true },
    department: String,
    body: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    likes: { type: [String], default: [] },
    votes: { type: [new Schema({ userId: String, option: Number }, { _id: false })], default: [] },
    comments: {
      type: [new Schema({ id: String, authorId: String, authorName: String, body: String, at: { type: Date, default: Date.now } }, { _id: false })],
      default: [],
    },
    expiresOn: String,
    deletedAt: Date,
  },
  { timestamps: true, collection: "hrms_posts" }
);

export interface IPolicyDocument extends Document {
  externalId: string;
  title: string;
  category: string;
  description?: string;
  file: IStoredFileRef;
  requiresAck: boolean;
  acks: Array<{ employeeId: string; email?: string; at: Date }>;
  active: boolean;
  publishedBy?: string;
}

const policyDocSchema = new Schema<IPolicyDocument>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    title: { type: String, required: true, trim: true },
    category: { type: String, default: "Policies" },
    description: String,
    file: { type: storedFileRefSchema, required: true },
    requiresAck: { type: Boolean, default: false },
    acks: { type: [new Schema({ employeeId: String, email: String, at: { type: Date, default: Date.now } }, { _id: false })], default: [] },
    active: { type: Boolean, default: true },
    publishedBy: String,
  },
  { timestamps: true, collection: "hrms_policy_documents" }
);

export interface IFormResponse extends Document {
  externalId: string;
  form: "feedback" | "finance";
  employeeId?: string; // omitted for anonymous feedback
  data: Record<string, string>;
  file?: IStoredFileRef;
  status: "new" | "resolved";
  reply?: string;
  resolvedBy?: string;
  resolvedAt?: Date;
  createdAt: Date;
}

const formResponseSchema = new Schema<IFormResponse>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    form: { type: String, enum: ["feedback", "finance"], required: true, index: true },
    employeeId: String,
    data: { type: Schema.Types.Mixed, required: true },
    file: storedFileRefSchema,
    status: { type: String, enum: ["new", "resolved"], default: "new" },
    reply: String,
    resolvedBy: String,
    resolvedAt: Date,
  },
  { timestamps: true, collection: "hrms_form_responses" }
);

export const QuickLink = mongoose.model<IQuickLink>("QuickLink", quickLinkSchema);
export const Post = mongoose.model<IPost>("Post", postSchema);
export const PolicyDocument = mongoose.model<IPolicyDocument>("PolicyDocument", policyDocSchema);
export const FormResponse = mongoose.model<IFormResponse>("FormResponse", formResponseSchema);
