import { z } from "zod";
import { AttendanceDay } from "../../models/Attendance";
import { Employee } from "../../models/Employee";
import { AttendanceRequest } from "../../models/TimeConfig";
import { closeInboxByDedupe, notifyUsers, upsertInboxItem } from "../../services/notifyService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { addDays } from "../../utils/dates";
import { findEmployee, getViewerEmployeeKey, getVisibleEmployeeKeys, isAdminOrHr } from "../../utils/identity";

export const listAttendanceRequests = asyncHandler(async (req, res) => {
  const { isAdmin, keys } = await getVisibleEmployeeKeys(req.user);
  const filter: Record<string, unknown> = {};
  if (typeof req.query.status === "string" && req.query.status) filter.status = req.query.status;
  if (typeof req.query.employeeId === "string" && req.query.employeeId) {
    const emp = await findEmployee(req.query.employeeId);
    if (!isAdmin && !(keys ?? []).includes(emp.kekaEmployeeId)) {
      throw new ApiError(403, "Forbidden.", "FORBIDDEN");
    }
    filter.kekaEmployeeId = emp.kekaEmployeeId;
  } else if (!isAdmin) {
    filter.kekaEmployeeId = { $in: keys ?? [] };
  }
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 500));
  const data = await AttendanceRequest.find(filter).sort({ createdAt: -1 }).limit(limit);
  res.json({ succeeded: true, data });
});

export const createAttendanceRequest = asyncHandler(async (req, res) => {
  const input = z
    .object({
      employeeId: z.string().min(1),
      kind: z.enum(["regularize", "wfh", "on_duty", "partial_day", "comp_off", "remote"]),
      fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      payload: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
      reason: z.string().min(2),
    })
    .parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    if (!me || me !== emp.kekaEmployeeId) throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }
  const doc = await AttendanceRequest.create({
    kekaEmployeeId: emp.kekaEmployeeId,
    employeeNumber: emp.employeeNumber,
    kind: input.kind,
    fromDate: input.fromDate,
    toDate: input.toDate,
    payload: input.payload,
    reason: input.reason,
  });
  await upsertInboxItem({
    kind: `attendance.${input.kind}`,
    title: `${emp.displayName} requested ${input.kind.replace(/_/g, " ")} (${input.fromDate})`,
    body: input.reason,
    assigneeId: emp.reportsTo?.id,
    assigneeRole: emp.reportsTo?.id ? undefined : "hr",
    subjectId: emp.kekaEmployeeId,
    link: `/inbox`,
    dedupeKey: `attreq:${doc.externalId}`,
  });
  res.status(201).json({ succeeded: true, data: doc });
});

export const decideAttendanceRequest = asyncHandler(async (req, res) => {
  const { status, decisionNote } = z
    .object({ status: z.enum(["approved", "rejected", "cancelled"]), decisionNote: z.string().optional() })
    .parse(req.body ?? {});
  const doc = await AttendanceRequest.findOne({ externalId: String(req.params.id) });
  if (!doc) throw new ApiError(404, "Attendance request not found.", "NOT_FOUND");
  const isAdmin = isAdminOrHr(req.user);
  const me = await getViewerEmployeeKey(req.user);
  const owner = await Employee.findOne({ kekaEmployeeId: doc.kekaEmployeeId }).select({ reportsTo: 1 }).lean();
  const isManager = Boolean(me && owner?.reportsTo?.id === me);
  const isSelf = Boolean(me && doc.kekaEmployeeId === me);

  if (status === "cancelled") {
    if (!isAdmin && !isSelf) throw new ApiError(403, "Forbidden.", "FORBIDDEN");
    if (doc.status !== "pending") throw new ApiError(400, "Only pending requests can be withdrawn.", "INVALID_STATE");
  } else {
    if (!isAdmin && !isManager) throw new ApiError(403, "Only HR, admin, or the reporting manager can decide requests.", "FORBIDDEN");
  }

  doc.status = status;
  doc.decisionNote = decisionNote;
  doc.decidedBy = req.user?.email;
  doc.decidedAt = new Date();
  await doc.save();

  if (status === "approved") {
    for (let d = doc.fromDate, i = 0; d <= doc.toDate && i < 60; d = addDays(d, 1), i++) {
      if (doc.kind === "wfh" || doc.kind === "on_duty" || doc.kind === "regularize") {
        const mappedStatus = doc.kind === "wfh" ? "wfh" : doc.kind === "on_duty" ? "on_duty" : "present";
        await AttendanceDay.findOneAndUpdate(
          { kekaEmployeeId: doc.kekaEmployeeId, date: d },
          {
            $set: {
              employeeNumber: doc.employeeNumber,
              status: mappedStatus,
              firstIn: doc.payload.firstIn ? String(doc.payload.firstIn) : undefined,
              lastOut: doc.payload.lastOut ? String(doc.payload.lastOut) : undefined,
              remark: doc.kind === "wfh" ? "WFH" : doc.kind === "on_duty" ? "On Duty" : "Present",
              note: doc.reason,
              source: "regularization",
              locked: true,
              updatedById: me ?? req.user?.id ?? null,
            },
          },
          { upsert: true }
        );
      }
    }
  }
  await closeInboxByDedupe(`attreq:${doc.externalId}`, req.user?.email, decisionNote);
  await notifyUsers([doc.kekaEmployeeId], {
    title: `Your ${doc.kind.replace(/_/g, " ")} request (${doc.fromDate}) was ${status}`,
    body: decisionNote,
    link: "/me/attendance",
    ref: `attreq:${doc.externalId}`,
  });
  res.json({ succeeded: true, data: doc });
});
