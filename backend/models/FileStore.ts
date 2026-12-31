import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";
import { storedFileRefSchema, type IStoredFileRef } from "./Payroll";

export interface IStoredFileDoc extends Document {
  externalId: string;
  name: string;
  mime: string;
  size: number;
  storage: IStoredFileRef;
  uploadedById?: string | null;
  createdAt: Date;
}

const storedFileDocSchema = new Schema<IStoredFileDoc>(
  {
    externalId: { type: String, unique: true, index: true, default: () => crypto.randomUUID() },
    name: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    storage: { type: storedFileRefSchema, required: true },
    uploadedById: { type: String, default: null },
  },
  { timestamps: true, collection: "hrms_files_meta" }
);

export const StoredFileDoc = mongoose.model<IStoredFileDoc>("StoredFileDoc", storedFileDocSchema);
