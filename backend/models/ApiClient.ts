import mongoose, { Schema, type Document } from "mongoose";

export interface IApiClient extends Document {
  name: string;
  clientId: string;
  clientSecretHash: string;
  apiKeyHash: string;
  scopes: string[];
  active: boolean;
  lastUsedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const apiClientSchema = new Schema<IApiClient>(
  {
    name: { type: String, required: true, trim: true },
    clientId: { type: String, required: true, unique: true, trim: true, index: true },
    clientSecretHash: { type: String, required: true },
    apiKeyHash: { type: String, required: true },
    scopes: { type: [String], default: ["kekaapi"] },
    active: { type: Boolean, default: true, index: true },
    lastUsedAt: { type: Date },
  },
  { timestamps: true, collection: "hrms_api_clients" }
);

export const ApiClient = mongoose.model<IApiClient>("ApiClient", apiClientSchema);
