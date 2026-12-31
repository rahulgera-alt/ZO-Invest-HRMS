import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export interface ISetting extends Document {
  key: string;
  value: unknown;
  updatedAt: Date;
}

const settingSchema = new Schema<ISetting>(
  {
    key: { type: String, required: true, unique: true, index: true },
    value: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, collection: "hrms_settings" }
);

export interface IHoliday extends Document {
  externalId: string;
  date: string; // YYYY-MM-DD
  name: string;
  createdAt: Date;
}

const holidaySchema = new Schema<IHoliday>(
  {
    externalId: { type: String, unique: true, default: () => crypto.randomUUID() },
    date: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
  },
  { timestamps: true, collection: "hrms_holidays" }
);

export const Setting = mongoose.model<ISetting>("Setting", settingSchema);
export const Holiday = mongoose.model<IHoliday>("Holiday", holidaySchema);
