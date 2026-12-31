import { z } from "zod";
import { env } from "../../config/env";
import { AttendanceDay } from "../../models/Attendance";
import { AuditLog } from "../../models/AuditLog";
import { applyCosecRows, parseCosecDaily } from "../../services/cosecService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { safeEqualHex } from "../../utils/crypto";
import { nowTimeIST, timeToMinutes, todayIST } from "../../utils/dates";
import { findEmployee, getViewerEmployeeKey, getVisibleEmployeeKeys, isAdminOrHr } from "../../utils/identity";

const attendanceSchema = z.object({
  employeeId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["present", "absent", "wfh", "on_duty", "holiday", "weekly_off", "leave", "half_day"]),
  firstIn: z.string().optional(),
  lastOut: z.string().optional(),
  workedMinutes: z.number().min(0).default(0),
  late: z.boolean().default(false),
  source: z.enum(["web", "cosec", "regularization", "manual"]).default("manual"),
  locked: z.boolean().default(false),
  note: z.string().optional(),
});

export const cosecSync = asyncHandler(async (req, res) => {
  const secret = env.cosecSyncSecret;
  const given = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  if (secret.length < 24 || !safeEqualHex(given, secret)) {
    throw new ApiError(401, "Unauthorized", "UNAUTHORIZED");
  }
  const text = typeof req.body === "string" ? req.body : String(req.body ?? "");
  if (text.length > 5_000_000) throw new ApiError(413, "Payload too large.", "PAYLOAD_TOO_LARGE");
  let rows;
  try {
    rows = parseCosecDaily(text);
  } catch (e) {
    throw new ApiError(400, (e as Error).message, "INVALID_COSEC_DATA");
  }
  const stats = await applyCosecRows(rows);
  await AuditLog.create({
    actorType: "system",
    actorLabel: "COSEC sync",
    action: "COSEC_SYNC",
    entity: "attendance",
    summary: `COSEC sync: ${stats.written} written, ${stats.skippedLocked} locked kept`,
  });
  res.json(stats);
});

export const listAttendance = asyncHandler(async (req, res) => {
  const { isAdmin, keys } = await getVisibleEmployeeKeys(req.user);
  const filter: Record<string, unknown> = {};
  if (typeof req.query.employeeId === "string" && req.query.employeeId) {
    const emp = await findEmployee(req.query.employeeId);
    if (!isAdmin && !(keys ?? []).includes(emp.kekaEmployeeId)) {
      throw new ApiError(403, "Forbidden.", "FORBIDDEN");
    }
    filter.kekaEmployeeId = emp.kekaEmployeeId;
  } else if (!isAdmin) {
    filter.kekaEmployeeId = { $in: keys ?? [] };
  }
  if (typeof req.query.from === "string" || typeof req.query.to === "string") {
    filter.date = {
      ...(typeof req.query.from === "string" ? { $gte: req.query.from } : {}),
      ...(typeof req.query.to === "string" ? { $lte: req.query.to } : {}),
    };
  }
  const rows = await AttendanceDay.find(filter).sort({ date: -1 }).limit(Math.min(10000, Number(req.query.limit) || 2000));
  res.json({ succeeded: true, data: rows });
});

export const upsertAttendance = asyncHandler(async (req, res) => {
  const input = attendanceSchema.parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  const row = await AttendanceDay.findOneAndUpdate(
    { kekaEmployeeId: emp.kekaEmployeeId, date: input.date },
    { ...input, kekaEmployeeId: emp.kekaEmployeeId, employeeNumber: emp.employeeNumber },
    { upsert: true, returnDocument: "after" }
  );
  res.json({ succeeded: true, data: row });
});

export const webClock = asyncHandler(async (req, res) => {
  const input = z.object({ employeeId: z.string().min(1), direction: z.enum(["IN", "OUT"]), note: z.string().optional() }).parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  if (!isAdminOrHr(req.user)) {
    const me = await getViewerEmployeeKey(req.user);
    if (!me || me !== emp.kekaEmployeeId) throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }
  const date = todayIST();
  const time = nowTimeIST();
  const cur = await AttendanceDay.findOne({ kekaEmployeeId: emp.kekaEmployeeId, date });
  const punches: Array<[string, "IN" | "OUT", string]> = [...(cur?.punches ?? []), [time, input.direction, "Web"]];
  const firstIn = cur?.firstIn ?? (input.direction === "IN" ? time : undefined);
  const lastOut = input.direction === "OUT" ? time : cur?.lastOut;
  const mIn = timeToMinutes(firstIn);
  const mOut = timeToMinutes(lastOut);
  const workedMinutes = mIn !== null && mOut !== null && mOut > mIn ? mOut - mIn : cur?.workedMinutes ?? 0;

  const row = await AttendanceDay.findOneAndUpdate(
    { kekaEmployeeId: emp.kekaEmployeeId, date },
    {
      $set: {
        employeeNumber: emp.employeeNumber,
        firstIn,
        lastOut,
        punches,
        workedMinutes,
        status: cur?.status === "wfh" || cur?.status === "on_duty" ? cur.status : "present",
        remark: cur?.remark ?? "Present",
        late: mIn !== null && mIn > 10 * 60,
        source: "web",
        note: input.note ?? cur?.note,
      },
    },
    { upsert: true, returnDocument: "after" }
  );
  res.json({ succeeded: true, data: row });
});

export const regularizeAttendance = asyncHandler(async (req, res) => {
  const input = z
    .object({
      employeeId: z.string().min(1),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      status: z.enum(["present", "absent", "wfh", "on_duty", "holiday", "weekly_off", "leave", "half_day"]),
      firstIn: z.string().optional(),
      lastOut: z.string().optional(),
      note: z.string().min(1),
    })
    .parse(req.body ?? {});
  const emp = await findEmployee(input.employeeId);
  const mIn = timeToMinutes(input.firstIn);
  const mOut = timeToMinutes(input.lastOut);
  const workedMinutes = mIn !== null && mOut !== null && mOut > mIn ? mOut - mIn : 0;

  const row = await AttendanceDay.findOneAndUpdate(
    { kekaEmployeeId: emp.kekaEmployeeId, date: input.date },
    {
      $set: {
        employeeNumber: emp.employeeNumber,
        status: input.status,
        firstIn: input.firstIn,
        lastOut: input.lastOut,
        workedMinutes,
        remark: input.status === "wfh" ? "WFH" : input.status === "on_duty" ? "On Duty" : "Present",
        note: input.note,
        source: "regularization",
        locked: true,
      },
    },
    { upsert: true, returnDocument: "after" }
  );
  res.json({ succeeded: true, data: row });
});

export const upsertAttendanceDay = asyncHandler(async (req, res) => {
  const input = z
    .object({
      employeeId: z.string().min(1),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      status: z.enum(["present", "absent", "wfh", "on_duty", "holiday", "weekly_off", "leave", "half_day"]).optional(),
      firstIn: z.string().nullable().optional(),
      lastOut: z.string().nullable().optional(),
      punches: z.array(z.tuple([z.string(), z.enum(["IN", "OUT"]), z.string()])).optional(),
      remark: z.string().nullable().optional(),
      note: z.string().nullable().optional(),
      workedMinutes: z.number().min(0).optional(),
      late: z.boolean().optional(),
      source: z.enum(["web", "cosec", "regularization", "manual", "sheet", "regularized", "request"]).optional(),
      locked: z.boolean().optional(),
    })
    .parse(req.body ?? {});

  const emp = await findEmployee(input.employeeId);
  const isAdmin = isAdminOrHr(req.user);
  const me = await getViewerEmployeeKey(req.user);
  const isManager = Boolean(me && emp.reportsTo?.id === me);
  if (!isAdmin && me !== emp.kekaEmployeeId && !isManager) {
    throw new ApiError(403, "Forbidden.", "FORBIDDEN");
  }

  const existing = await AttendanceDay.findOne({ kekaEmployeeId: emp.kekaEmployeeId, date: input.date });
  if (!isAdmin && existing?.locked) {
    throw new ApiError(403, "This attendance day is locked.", "LOCKED");
  }

  const $set: Record<string, unknown> = {
    employeeNumber: emp.employeeNumber,
    updatedById: me ?? req.user?.id ?? null,
  };
  const $unset: Record<string, 1> = {};

  for (const field of ["firstIn", "lastOut", "remark", "note"] as const) {
    if (input[field] === null) $unset[field] = 1;
    else if (input[field] !== undefined) $set[field] = input[field];
  }
  if (input.punches !== undefined) $set.punches = input.punches;
  if (input.status !== undefined) $set.status = input.status;
  if (input.source !== undefined) $set.source = isAdmin ? input.source : "web";
  if (input.locked !== undefined && isAdmin) $set.locked = input.locked;
  if (input.late !== undefined) $set.late = input.late;

  const firstIn = input.firstIn === null ? undefined : (input.firstIn ?? existing?.firstIn);
  const lastOut = input.lastOut === null ? undefined : (input.lastOut ?? existing?.lastOut);
  const mIn = timeToMinutes(firstIn);
  const mOut = timeToMinutes(lastOut);
  if (input.workedMinutes !== undefined) {
    $set.workedMinutes = input.workedMinutes;
  } else if (mIn !== null && mOut !== null && mOut > mIn) {
    $set.workedMinutes = mOut - mIn;
  }
  if (input.late === undefined && mIn !== null) {
    $set.late = mIn > 10 * 60;
  }

  const update: Record<string, unknown> = { $set };
  if (Object.keys($unset).length > 0) update.$unset = $unset;
  const row = await AttendanceDay.findOneAndUpdate(
    { kekaEmployeeId: emp.kekaEmployeeId, date: input.date },
    update,
    { upsert: true, returnDocument: "after" }
  );
  res.json({ succeeded: true, data: row });
});
