import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export interface IInboxItem extends Document {
  externalId: string;
  kind: string;
  title: string;
  body?: string;
  assigneeId?: string; // kekaEmployeeId or email
  assigneeRole?: "employee" | "hr" | "admin";
  subjectId?: string;
  link?: string;
  status: "pending" | "done" | "dismissed";
  dedupeKey?: string;
  closedAt?: Date;
  closedBy?: string;
  closeNote?: string;
  createdAt: Date;
}

const inboxItemSchema = new Schema<IInboxItem>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kind: { type: String, required: true, index: true },
    title: { type: String, required: true },
    body: String,
    assigneeId: { type: String, index: true },
    assigneeRole: { type: String, enum: ["employee", "hr", "admin"], index: true },
    subjectId: String,
    link: String,
    status: { type: String, enum: ["pending", "done", "dismissed"], default: "pending", index: true },
    dedupeKey: { type: String, unique: true, sparse: true },
    closedAt: Date,
    closedBy: String,
    closeNote: String,
  },
  { timestamps: true, collection: "hrms_inbox_items" }
);

export interface INotification extends Document {
  externalId: string;
  recipientId: string; // kekaEmployeeId
  title: string;
  body?: string;
  link?: string;
  ref?: string;
  readAt?: Date;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    recipientId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    body: String,
    link: String,
    ref: { type: String, index: true },
    readAt: Date,
  },
  { timestamps: true, collection: "hrms_notifications" }
);

export interface IActivity extends Document {
  ref: string;
  actorId?: string;
  actorLabel: string;
  action: string;
  note?: string;
  at: Date;
}

const activitySchema = new Schema<IActivity>(
  {
    ref: { type: String, required: true, index: true },
    actorId: String,
    actorLabel: { type: String, required: true },
    action: { type: String, required: true },
    note: String,
    at: { type: Date, default: Date.now },
  },
  { collection: "hrms_activity" }
);

export const InboxItem = mongoose.model<IInboxItem>("InboxItem", inboxItemSchema);
export const Notification = mongoose.model<INotification>("Notification", notificationSchema);
export const Activity = mongoose.model<IActivity>("Activity", activitySchema);
