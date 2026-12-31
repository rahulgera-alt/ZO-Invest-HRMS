import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export interface IAddress {
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  zip?: string;
  postalCode?: string;
  countryCode?: string;
}

export interface IGroupRef {
  id?: string;
  groupType: number; // 1 = Business Unit, 2 = Department, 3 = Location (Keka convention)
  title: string;
}

export interface IFinancialDetails {
  panNumber?: string;
  bankDetails?: {
    name?: string;
    branchName?: string;
    accountNumber?: string;
    ifscCode?: string;
    nameOnTheAccount?: string;
  };
  pfAccountInformation?: {
    establishmentId?: string;
    universalAccountNumber?: string;
    pfNumber?: string;
    pfJoinDate?: string;
    contributionToPf?: boolean;
    nameOnTheAccount?: string;
  };
  esiAccountInformation?: {
    esiEstablishmentId?: string;
    esiNumber?: string;
    isESIEligible?: boolean;
  };
  ptDetails?: {
    state?: string;
    registeredLocation?: string;
  };
  lwfStatus?: boolean;
}

export interface IEmployee extends Document {
  kekaEmployeeId: string;
  employeeNumber: string;
  firstName: string;
  middleName?: string;
  lastName?: string;
  displayName: string;
  email?: string;
  personalEmail?: string;
  mobilePhone?: string;
  workPhone?: string;
  homePhone?: string;
  dateOfBirth?: string;
  gender?: string;
  panNumber?: string;
  permanentAddress?: IAddress;
  currentAddress?: IAddress;
  department?: string;
  designation?: string;
  businessUnit?: string;
  location?: string;
  city?: string;
  countryCode?: string;
  groups: IGroupRef[];
  joiningDate?: string;
  resignationSubmittedDate?: string;
  exitDate?: string;
  exitType?: number | string;
  exitReason?: string;
  noticePeriodDays?: number;
  employmentStatus: 0 | 1; // 0 = Working, 1 = Relieved (Keka enum)
  hrmsStatus: "onboarding" | "probation" | "active" | "notice" | "exited";
  employmentType: "full_time" | "intern" | "contract" | "consultant";
  role: "employee" | "hr" | "admin";
  timePolicyId?: string;
  leavePlanId?: string;
  inProbation: boolean;
  reportsTo?: {
    id?: string;
    employeeNumber?: string;
    firstName?: string;
    lastName?: string;
    displayName?: string;
    email?: string;
  };
  financialDetails?: IFinancialDetails;
  cosecUserId?: string;
  meta?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const addressSchema = new Schema<IAddress>(
  {
    addressLine1: String,
    addressLine2: String,
    city: String,
    state: String,
    zip: String,
    postalCode: String,
    countryCode: String,
  },
  { _id: false }
);

const groupSchema = new Schema<IGroupRef>(
  {
    id: String,
    groupType: { type: Number, required: true },
    title: { type: String, required: true },
  },
  { _id: false }
);

const employeeSchema = new Schema<IEmployee>(
  {
    kekaEmployeeId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      default: () => crypto.randomUUID(),
    },
    employeeNumber: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    firstName: { type: String, required: true, trim: true },
    middleName: { type: String, trim: true },
    lastName: { type: String, trim: true, default: "" },
    displayName: { type: String, required: true, trim: true, index: true },
    email: { type: String, lowercase: true, trim: true, sparse: true, index: true },
    personalEmail: { type: String, lowercase: true, trim: true, sparse: true, index: true },
    mobilePhone: { type: String, trim: true },
    workPhone: { type: String, trim: true },
    homePhone: { type: String, trim: true },
    dateOfBirth: { type: String },
    gender: { type: String },
    panNumber: { type: String, uppercase: true, trim: true },
    permanentAddress: addressSchema,
    currentAddress: addressSchema,
    department: { type: String, trim: true, index: true },
    designation: { type: String, trim: true },
    businessUnit: { type: String, trim: true },
    location: { type: String, trim: true },
    city: { type: String, trim: true },
    countryCode: { type: String, trim: true, default: "IN" },
    groups: { type: [groupSchema], default: [] },
    joiningDate: { type: String },
    resignationSubmittedDate: { type: String },
    exitDate: { type: String },
    exitType: { type: Schema.Types.Mixed },
    exitReason: { type: String },
    noticePeriodDays: { type: Number },
    employmentStatus: { type: Number, enum: [0, 1], default: 0, index: true },
    hrmsStatus: { type: String, enum: ["onboarding", "probation", "active", "notice", "exited"], default: "active", index: true },
    employmentType: { type: String, enum: ["full_time", "intern", "contract", "consultant"], default: "full_time" },
    role: { type: String, enum: ["employee", "hr", "admin"], default: "employee" },
    timePolicyId: { type: String, trim: true },
    leavePlanId: { type: String, trim: true },
    inProbation: { type: Boolean, default: false, index: true },
    reportsTo: {
      type: new Schema(
        {
          id: String,
          employeeNumber: String,
          firstName: String,
          lastName: String,
          displayName: String,
          email: String,
        },
        { _id: false }
      ),
    },
    financialDetails: {
      type: new Schema<IFinancialDetails>(
        {
          panNumber: String,
          bankDetails: {
            type: new Schema(
              {
                name: String,
                branchName: String,
                accountNumber: String,
                ifscCode: String,
                nameOnTheAccount: String,
              },
              { _id: false }
            ),
          },
          pfAccountInformation: {
            type: new Schema(
              {
                establishmentId: String,
                universalAccountNumber: String,
                pfNumber: String,
                pfJoinDate: String,
                contributionToPf: Boolean,
                nameOnTheAccount: String,
              },
              { _id: false }
            ),
          },
          esiAccountInformation: {
            type: new Schema(
              {
                esiEstablishmentId: String,
                esiNumber: String,
                isESIEligible: Boolean,
              },
              { _id: false }
            ),
          },
          ptDetails: {
            type: new Schema(
              {
                state: String,
                registeredLocation: String,
              },
              { _id: false }
            ),
          },
          lwfStatus: Boolean,
        },
        { _id: false }
      ),
    },
    cosecUserId: { type: String, trim: true, sparse: true },
    meta: { type: Schema.Types.Mixed },
  },
  { timestamps: true, collection: "hrms_employees" }
);

export const Employee = mongoose.model<IEmployee>("Employee", employeeSchema);
