import crypto from "crypto";
import { z } from "zod";
import { AuditLog } from "../../models/AuditLog";
import { Employee, type IEmployee } from "../../models/Employee";
import { HrisDocument } from "../../models/HrisDocument";
import { EmployeeSalary, FnFSettlement, Form16Record } from "../../models/Payroll";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { findEmployee, getViewerEmployeeKey, isAdminOrHr } from "../../utils/identity";
import { escapeRegex, parsePageParams } from "../../utils/pagination";

const addressSchema = z
  .object({
    addressLine1: z.string().optional(),
    addressLine2: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    zip: z.string().optional(),
    postalCode: z.string().optional(),
    countryCode: z.string().optional(),
  })
  .optional();

const createEmployeeSchema = z.object({
  kekaEmployeeId: z.string().optional(),
  employeeNumber: z.string().min(1),
  firstName: z.string().min(1),
  middleName: z.string().optional(),
  lastName: z.string().optional(),
  displayName: z.string().optional(),
  email: z.string().email().optional(),
  personalEmail: z.string().email().optional(),
  mobilePhone: z.string().optional(),
  workPhone: z.string().optional(),
  homePhone: z.string().optional(),
  dateOfBirth: z.string().optional(),
  gender: z.string().optional(),
  panNumber: z.string().optional(),
  permanentAddress: addressSchema,
  currentAddress: addressSchema,
  department: z.string().optional(),
  designation: z.string().optional(),
  businessUnit: z.string().optional(),
  location: z.string().optional(),
  city: z.string().optional(),
  countryCode: z.string().optional(),
  joiningDate: z.string().optional(),
  resignationSubmittedDate: z.string().optional(),
  exitDate: z.string().optional(),
  exitType: z.union([z.number(), z.string()]).optional(),
  exitReason: z.string().optional(),
  noticePeriodDays: z.number().optional(),
  employmentStatus: z.union([z.literal(0), z.literal(1)]).default(0),
  hrmsStatus: z.enum(["onboarding", "probation", "active", "notice", "exited"]).optional(),
  employmentType: z.enum(["full_time", "intern", "contract", "consultant"]).optional(),
  role: z.enum(["employee", "hr", "admin"]).optional(),
  timePolicyId: z.string().nullable().optional(),
  leavePlanId: z.string().nullable().optional(),
  managerId: z.string().nullable().optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
  inProbation: z.boolean().default(false),
  reportsTo: z
    .object({
      id: z.string().optional(),
      employeeNumber: z.string().optional(),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      displayName: z.string().optional(),
      email: z.string().optional(),
    })
    .optional(),
  cosecUserId: z.string().optional(),
});

function maskEmployeeDoc(emp: IEmployee, isAdmin: boolean, viewerKey: string | null) {
  const obj = emp.toObject();
  if (isAdmin || (viewerKey && (obj.kekaEmployeeId === viewerKey || obj.reportsTo?.id === viewerKey))) {
    return obj;
  }
  delete obj.mobilePhone;
  delete obj.personalEmail;
  delete obj.workPhone;
  delete obj.homePhone;
  delete obj.dateOfBirth;
  delete obj.gender;
  delete obj.panNumber;
  delete obj.permanentAddress;
  delete obj.currentAddress;
  delete obj.financialDetails;
  delete obj.cosecUserId;
  return { ...obj, role: "employee" as const };
}

export const listEmployees = asyncHandler(async (req, res) => {
  const params = parsePageParams(req.query as Record<string, unknown>, 50);
  const filter: Record<string, unknown> = {};
  if (typeof req.query.status === "string") {
    filter.employmentStatus = req.query.status === "relieved" || req.query.status === "1" ? 1 : 0;
  }
  if (typeof req.query.department === "string" && req.query.department) {
    filter.department = req.query.department;
  }
  if (typeof req.query.q === "string" && req.query.q.trim()) {
    const rx = new RegExp(escapeRegex(req.query.q.trim()), "i");
    filter.$or = [{ displayName: rx }, { employeeNumber: rx }, { email: rx }, { personalEmail: rx }];
  }
  const isAdmin = isAdminOrHr(req.user);
  const [total, rows, me] = await Promise.all([
    Employee.countDocuments(filter),
    Employee.find(filter).sort({ employeeNumber: 1 }).skip(params.skip).limit(Math.min(5000, Number(req.query.limit) || params.pageSize)),
    isAdmin ? Promise.resolve(null) : getViewerEmployeeKey(req.user),
  ]);
  res.json({
    succeeded: true,
    data: rows.map((r) => maskEmployeeDoc(r, isAdmin, me)),
    totalRecords: total,
    pageNumber: params.pageNumber,
    pageSize: params.pageSize,
  });
});

export const getEmployee = asyncHandler(async (req, res) => {
  const emp = await findEmployee(String(req.params.id));
  const isAdmin = isAdminOrHr(req.user);
  const me = isAdmin ? null : await getViewerEmployeeKey(req.user);
  const canSeePayroll = isAdmin || Boolean(me && me === emp.kekaEmployeeId);
  const [salary, fnf, form16, documents] = canSeePayroll
    ? await Promise.all([
        EmployeeSalary.findOne({ kekaEmployeeId: emp.kekaEmployeeId, isCurrent: true }),
        FnFSettlement.findOne({ kekaEmployeeId: emp.kekaEmployeeId }),
        Form16Record.find({ kekaEmployeeId: emp.kekaEmployeeId }).sort({ financialYear: -1 }),
        HrisDocument.find({ kekaEmployeeId: emp.kekaEmployeeId }).sort({ createdAt: -1 }),
      ])
    : [null, null, [], []];
  res.json({ succeeded: true, data: { employee: maskEmployeeDoc(emp, isAdmin, me), salary, fnf, form16, documents } });
});

export const createEmployee = asyncHandler(async (req, res) => {
  const input = createEmployeeSchema.parse(req.body ?? {});
  const displayName =
    input.displayName?.trim() || [input.firstName, input.middleName, input.lastName].filter(Boolean).join(" ").trim();
  const groups = [
    ...(input.businessUnit ? [{ groupType: 1, title: input.businessUnit }] : []),
    ...(input.department ? [{ groupType: 2, title: input.department }] : []),
    ...(input.location ? [{ groupType: 3, title: input.location }] : []),
  ];
  let reportsTo = input.reportsTo;
  if (input.managerId && !reportsTo) {
    const mgr = await Employee.findOne({ kekaEmployeeId: input.managerId }).lean();
    if (mgr) {
      reportsTo = { id: mgr.kekaEmployeeId, employeeNumber: mgr.employeeNumber, firstName: mgr.firstName, lastName: mgr.lastName, displayName: mgr.displayName, email: mgr.email };
    }
  }
  const emp = await Employee.create({
    ...input,
    timePolicyId: input.timePolicyId ?? undefined,
    leavePlanId: input.leavePlanId ?? undefined,
    reportsTo,
    kekaEmployeeId: input.kekaEmployeeId || crypto.randomUUID(),
    employeeNumber: input.employeeNumber.trim().toUpperCase(),
    displayName,
    groups,
  });
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "system",
    action: "EMPLOYEE_CREATED",
    entity: "employee",
    entityId: emp.kekaEmployeeId,
    summary: `Created employee ${emp.displayName} (${emp.employeeNumber})`,
  });
  res.status(201).json({ succeeded: true, data: emp });
});

export const updateEmployee = asyncHandler(async (req, res) => {
  const emp = await findEmployee(String(req.params.id));
  const isAdmin = isAdminOrHr(req.user);
  const isSelf = req.user?.email?.toLowerCase() === emp.email?.toLowerCase() || (req.user?.employeeId && String(emp._id) === req.user.employeeId);
  if (!isAdmin && !isSelf) throw new ApiError(403, "Forbidden.", "FORBIDDEN");

  const b = req.body ?? {};
  if (b.mobilePhone !== undefined || b.phone !== undefined) emp.mobilePhone = String(b.mobilePhone ?? b.phone ?? "").trim() || undefined;
  if (b.personalEmail !== undefined) emp.personalEmail = String(b.personalEmail ?? "").trim().toLowerCase() || undefined;

  if (isAdmin) {
    const patch = createEmployeeSchema.partial().parse(b);
    Object.assign(emp, patch);
    if (b.role !== undefined) emp.role = b.role;
    if (b.employmentType !== undefined) emp.employmentType = b.employmentType;
    if (b.timePolicyId !== undefined) emp.timePolicyId = b.timePolicyId || undefined;
    if (b.leavePlanId !== undefined) emp.leavePlanId = b.leavePlanId || undefined;
    if (b.hrmsStatus !== undefined) {
      emp.hrmsStatus = b.hrmsStatus;
      emp.employmentStatus = b.hrmsStatus === "exited" ? 1 : 0;
      emp.inProbation = b.hrmsStatus === "probation";
    }
    if (b.managerId !== undefined) {
      if (!b.managerId) emp.reportsTo = undefined;
      else {
        const mgr = await Employee.findOne({ kekaEmployeeId: String(b.managerId) }).lean();
        emp.reportsTo = mgr ? { id: mgr.kekaEmployeeId, employeeNumber: mgr.employeeNumber, firstName: mgr.firstName, lastName: mgr.lastName, displayName: mgr.displayName, email: mgr.email } : undefined;
      }
    }
    if (b.exitDate === null) emp.exitDate = undefined;
    if (b.firstName || b.middleName || b.lastName) {
      emp.displayName = patch.displayName?.trim() || [emp.firstName, emp.middleName, emp.lastName].filter(Boolean).join(" ").trim();
    }
  }
  await emp.save();
  if (emp.employmentStatus !== undefined) {
    await EmployeeSalary.updateMany({ kekaEmployeeId: emp.kekaEmployeeId }, { $set: { employmentStatus: emp.employmentStatus } });
  }
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "system",
    action: "EMPLOYEE_UPDATED",
    entity: "employee",
    entityId: emp.kekaEmployeeId,
    summary: `Updated employee ${emp.displayName} (${emp.employeeNumber})`,
  });
  res.json({ succeeded: true, data: emp });
});
