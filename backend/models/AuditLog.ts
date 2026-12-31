import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export interface IAuditLog extends Document {
  externalId: string;
  actorType: "user" | "api_client" | "system";
  actorId?: string | null;
  actorLabel: string;
  action: string;
  entity: string;
  entityId?: string;
  summary: string;
  changes?: Record<string, { from: unknown; to: unknown }> | null;
  meta?: Record<string, unknown>;
  at: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    actorType: { type: String, enum: ["user", "api_client", "system"], default: "system" },
    actorId: { type: String, default: null },
    actorLabel: { type: String, required: true },
    action: { type: String, required: true, index: true },
    entity: { type: String, required: true, index: true },
    entityId: String,
    summary: { type: String, required: true },
    changes: Schema.Types.Mixed,
    meta: Schema.Types.Mixed,
    at: { type: Date, default: Date.now, index: true },
  },
  { collection: "hrms_audit_logs" }
);

export const AuditLog = mongoose.model<IAuditLog>("AuditLog", auditLogSchema);
