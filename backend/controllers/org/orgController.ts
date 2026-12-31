import bcrypt from "bcryptjs";
import crypto from "crypto";
import { z } from "zod";
import { env } from "../../config/env";
import { sendMail } from "../../mail/mailer";
import { welcomeEmailTemplate } from "../../mail/templates";
import { AttendanceDay } from "../../models/Attendance";
import { AuditLog } from "../../models/AuditLog";
import { PolicyDocument } from "../../models/Content";
import { Employee } from "../../models/Employee";
import { ExitRecord } from "../../models/Exits";
import { Job } from "../../models/Hire";
import { LeaveRequest } from "../../models/Leave";
import { User } from "../../models/User";
import { asyncHandler } from "../../utils/asyncHandler";
import { isAdminOrHr } from "../../utils/identity";
import { escapeRegex } from "../../utils/pagination";

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export const orgDashboard = asyncHandler(async (_req, res) => {
  const [total, active, relieved, inProbation, pendingLeaves, activeExits, openJobs, byDept] = await Promise.all([
    Employee.countDocuments(),
    Employee.countDocuments({ employmentStatus: 0 }),
    Employee.countDocuments({ employmentStatus: 1 }),
    Employee.countDocuments({ employmentStatus: 0, inProbation: true }),
    LeaveRequest.countDocuments({ status: "pending" }),
    ExitRecord.countDocuments({ status: { $in: ["under_review", "in_progress"] } }),
    Job.countDocuments({ status: "open" }),
    Employee.aggregate([
      { $match: { employmentStatus: 0 } },
      { $group: { _id: { $ifNull: ["$department", "Unassigned"] }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
  ]);
  res.json({
    succeeded: true,
    data: { total, active, relieved, inProbation, pendingLeaves, activeExits, openJobs, byDepartment: byDept },
  });
});

export const orgTree = asyncHandler(async (_req, res) => {
  const people = await Employee.find({ employmentStatus: 0 })
    .select({ kekaEmployeeId: 1, employeeNumber: 1, displayName: 1, designation: 1, department: 1, reportsTo: 1 })
    .sort({ displayName: 1 })
    .lean();
  res.json({ succeeded: true, data: people });
});

export const globalSearch = asyncHandler(async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (q.length < 2) return res.json({ succeeded: true, data: { employees: [], documents: [], jobs: [] } });
  const rx = new RegExp(escapeRegex(q), "i");
  const isAdmin = isAdminOrHr(req.user);

  const [employees, documents, jobs] = await Promise.all([
    Employee.find({
      ...(isAdmin ? {} : { employmentStatus: 0 }),
      $or: [{ displayName: rx }, { employeeNumber: rx }, { email: rx }, { designation: rx }, { department: rx }],
    })
      .select({ kekaEmployeeId: 1, employeeNumber: 1, displayName: 1, designation: 1, department: 1, employmentStatus: 1 })
      .limit(12)
      .lean(),
    PolicyDocument.find({ active: true, $or: [{ title: rx }, { category: rx }] })
      .select({ externalId: 1, title: 1, category: 1 })
      .limit(8)
      .lean(),
    Job.find({
      ...(isAdmin ? {} : { visibility: { $ne: "confidential" } }),
      $or: [{ title: rx }, { code: rx }],
    })
      .select({ externalId: 1, code: 1, title: 1, status: 1 })
      .limit(8)
      .lean(),
  ]);
  res.json({ succeeded: true, data: { employees, documents, jobs } });
});

export const addEmployeeFull = asyncHandler(async (req, res) => {
  const input = z
    .object({
      firstName: z.string().min(1),
      lastName: z.string().default(""),
      email: z.string().email().optional(),
      personalEmail: z.string().email().optional(),
      mobilePhone: z.string().optional(),
      designation: z.string().optional(),
      department: z.string().optional(),
      location: z.string().optional(),
      joiningDate: z.string().optional(),
      employmentType: z.enum(["full_time", "intern", "contract", "consultant"]).default("full_time"),
      role: z.enum(["employee", "hr", "admin"]).default("employee"),
      inProbation: z.boolean().default(false),
      managerId: z.string().optional(),
      password: z.string().min(8).max(128).regex(/[a-z]/i).regex(/\d/).optional(),
      sendWelcomeEmail: z.boolean().default(false),
    })
    .parse(req.body ?? {});

  const count = await Employee.countDocuments();
  const employeeNumber = `ZOI-${String(count + 1).padStart(4, "0")}`;
  const manager = input.managerId
    ? await Employee.findOne({ $or: [{ kekaEmployeeId: input.managerId }, { employeeNumber: input.managerId.toUpperCase() }] }).lean()
    : null;

  const emp = await Employee.create({
    kekaEmployeeId: crypto.randomUUID(),
    employeeNumber,
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    displayName: `${input.firstName} ${input.lastName}`.trim(),
    email: input.email?.toLowerCase(),
    personalEmail: input.personalEmail?.toLowerCase(),
    mobilePhone: input.mobilePhone,
    designation: input.designation,
    department: input.department,
    location: input.location,
    joiningDate: input.joiningDate,
    employmentType: input.employmentType,
    role: input.role,
    inProbation: input.inProbation,
    hrmsStatus: input.inProbation ? "probation" : "active",
    employmentStatus: 0,
    reportsTo: manager
      ? {
          id: manager.kekaEmployeeId,
          employeeNumber: manager.employeeNumber,
          firstName: manager.firstName,
          lastName: manager.lastName,
          displayName: manager.displayName,
          email: manager.email,
        }
      : undefined,
    groups: [
      ...(input.department ? [{ groupType: 2, title: input.department }] : []),
      ...(input.location ? [{ groupType: 3, title: input.location }] : []),
    ],
  });

  if (input.email && input.password) {
    await User.findOneAndUpdate(
      { email: input.email.toLowerCase() },
      {
        email: input.email.toLowerCase(),
        name: emp.displayName,
        passwordHash: await bcrypt.hash(input.password, 10),
        role: input.role,
        employeeId: emp._id,
        active: true,
      },
      { upsert: true }
    );
  }
  if (input.sendWelcomeEmail && input.email) {
    await sendMail({ to: input.email, ...welcomeEmailTemplate(emp.displayName, input.email, `${env.frontendUrl}/login`) });
  }
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "admin",
    action: "EMPLOYEE_ADDED",
    entity: "employee",
    entityId: emp.kekaEmployeeId,
    summary: `Added ${emp.displayName} (${emp.employeeNumber})`,
  });
  res.status(201).json({ succeeded: true, data: emp });
});

export const exportPeopleCsv = asyncHandler(async (_req, res) => {
  const rows = await Employee.find().sort({ employeeNumber: 1 }).lean();
  const header = ["Employee Number", "Name", "Email", "Department", "Designation", "Location", "Status", "DOJ", "Exit Date"];
  const lines = [
    header.map(csvCell).join(","),
    ...rows.map((e) =>
      [e.employeeNumber, e.displayName, e.email, e.department, e.designation, e.location, e.employmentStatus === 1 ? "Relieved" : "Working", e.joiningDate, e.exitDate]
        .map(csvCell)
        .join(",")
    ),
  ];
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="employees.csv"');
  res.send(lines.join("\n"));
});

export const exportAttendanceCsv = asyncHandler(async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (typeof req.query.from === "string" || typeof req.query.to === "string") {
    filter.date = {
      ...(typeof req.query.from === "string" ? { $gte: req.query.from } : {}),
      ...(typeof req.query.to === "string" ? { $lte: req.query.to } : {}),
    };
  }
  const rows = await AttendanceDay.find(filter).sort({ date: -1, employeeNumber: 1 }).limit(5000).lean();
  const header = ["Employee Number", "Date", "Status", "First IN", "Last OUT", "Worked Minutes", "Late", "Source", "Locked"];
  const lines = [
    header.map(csvCell).join(","),
    ...rows.map((r) => [r.employeeNumber, r.date, r.status, r.firstIn, r.lastOut, r.workedMinutes, r.late, r.source, r.locked].map(csvCell).join(",")),
  ];
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="attendance.csv"');
  res.send(lines.join("\n"));
});
