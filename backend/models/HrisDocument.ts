import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";
import { storedFileRefSchema, type IStoredFileRef } from "./Payroll";

export interface IHrisAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  storage: IStoredFileRef;
}

export interface IHrisDocument extends Document {
  externalId: string;
  kekaEmployeeId: string;
  employeeNumber: string;
  documentTypeId: string;
  documentTypeName: string;
  title: string;
  description?: string;
  fields?: Record<string, unknown>;
  attachments: IHrisAttachment[];
  uploadedBy?: string;
}

const attachmentSchema = new Schema<IHrisAttachment>(
  {
    id: { type: String, required: true, default: () => crypto.randomUUID() },
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    storage: { type: storedFileRefSchema, required: true },
  },
  { _id: false }
);

const hrisDocumentSchema = new Schema<IHrisDocument>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    kekaEmployeeId: { type: String, required: true, index: true },
    employeeNumber: { type: String, required: true, uppercase: true, index: true },
    documentTypeId: { type: String, required: true, index: true },
    documentTypeName: { type: String, required: true },
    title: { type: String, required: true },
    description: String,
    fields: Schema.Types.Mixed,
    attachments: { type: [attachmentSchema], default: [] },
    uploadedBy: String,
  },
  { timestamps: true, collection: "hrms_documents" }
);

export const HrisDocument = mongoose.model<IHrisDocument>("HrisDocument", hrisDocumentSchema);
