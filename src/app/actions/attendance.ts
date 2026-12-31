"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { getTimeLeaveState } from "@/lib/api-store";
import type * as T from "@/lib/types";
import { requireViewer, requirePeopleAdmin } from "@/lib/auth/current";
import { approverFor, canDecide } from "@/lib/access";
import { audit } from "@/lib/audit";
import { autoClose } from "@/lib/inbox";
import { getHolidays, getSettings } from "@/lib/settings";
import { addDays, dowOf, fmtDay, normTime, nowTimeIST, secs, todayIST } from "@/lib/dates";
import { REG_STATUSES, REQUEST_KIND_NAME } from "@/lib/att-constants";
import { checkPartial, checkRegularize, checkWork, clockAccess, metres, policyFor } from "@/lib/time-policy";
import { saveUpload } from "@/lib/files";
import { typesFor } from "@/lib/leave";

export type ActState = { ok?: string; error?: string } | undefined;
type Punch = [string, "IN" | "OUT", string];

async function upsertDay(
  employeeId: string,
  date: string,
  set: { firstIn?: string | null; lastOut?: string | null; punches?: Punch[]; remark?: string | null; note?: string | null; source?: string; locked?: number | boolean },
  _byId: string
) {
  const { attendanceDays } = await getTimeLeaveState();
  const cur = attendanceDays.find((d) => d.employeeId === employeeId && d.date === date) ?? null;
  await backendJson("PUT", "/api/hrms/attendance/days", {
    employeeId,
    date,
    punches: set.punches ?? cur?.punches ?? [],
    firstIn: set.firstIn !== undefined ? set.firstIn : cur?.firstIn ?? null,
    lastOut: set.lastOut !== undefined ? set.lastOut : cur?.lastOut ?? null,
    remark: set.remark !== undefined ? set.remark : cur?.remark ?? null,
    note: set.note !== undefined ? set.note : cur?.note ?? null,
    source: set.source ?? cur?.source ?? "request",
    locked: set.locked !== undefined ? Boolean(set.locked) : Boolean(cur?.locked),
  });
  return cur;
}

/* ───────────── Web clock-in / out ───────────── */

const Spot = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), comment: z.string().trim().max(300).optional() });

export async function clockPunch(input?: { lat: number; lng: number; comment?: string }): Promise<{ error?: string; ok?: string }> {
  const v = await requireViewer();
  const access = await clockAccess(v.id);
  if (!access) return { error: "Online clock-in isn't allowed by your time tracking policy. Use the biometric device." };
  const remote = access.mode === "remote";
  const policy = await policyFor(v.id);
  let spot: z.infer<typeof Spot> | null = null;
  if (remote) {
    const p = Spot.safeParse(input);
    if (!p.success) return { error: "Your location is needed for a remote clock-in. Allow location access and try again." };
    spot = p.data;
    if (access.comment && !spot.comment) return { error: "Add a comment for this remote clock-in." };
    const geo = policy.remote.geo;
    if (geo.on) {
      const away = metres(spot, geo);
      if (away > geo.radius) return { error: `You're about ${away >= 1000 ? `${(away / 1000).toFixed(1)} km` : `${away} m`} from the allowed location (limit ${geo.radius} m).` };
    }
  }
  const { attendanceDays, attendanceRequests } = await getTimeLeaveState();
  const date = todayIST();
  const time = nowTimeIST();
  const cur = attendanceDays.find((d) => d.employeeId === v.id && d.date === date);
  const punches: Punch[] = [...(cur?.punches ?? [])];
  const last = [...punches].sort((a, b) => a[0].localeCompare(b[0])).at(-1);
  const io: "IN" | "OUT" = last?.[1] === "IN" ? "OUT" : "IN";
  punches.push([time, io, remote ? "Remote" : "Web"]);
  const ins = punches.filter((p) => p[1] === "IN").map((p) => p[0]).sort();
  const outs = punches.filter((p) => p[1] === "OUT").map((p) => p[0]).sort();
  const firstIn = cur?.firstIn && (!ins[0] || cur.firstIn < ins[0]) ? cur.firstIn : ins[0] ?? null;
  const lastOut = outs.at(-1) && (!cur?.lastOut || outs.at(-1)! > cur.lastOut) ? outs.at(-1)! : cur?.lastOut ?? null;
  await backendJson("PUT", "/api/hrms/attendance/days", {
    employeeId: v.id,
    date,
    punches,
    firstIn,
    lastOut,
    remark: cur?.remark ?? null,
    note: cur?.note ?? null,
    source: cur?.locked ? cur.source : "web",
    locked: Boolean(cur?.locked),
  });
  const where = spot ? ` from ${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}${spot.comment ? `: ${spot.comment}` : ""}` : "";
  await audit({ actorId: v.id, actorLabel: v.name }, io === "IN" ? "CLOCK_IN" : "CLOCK_OUT", "attendance", `${v.id}:${date}`, `${remote ? "Remote" : "Web"} clock-${io.toLowerCase()} at ${time.slice(0, 5)}${where}`);

  if (remote && access.approval && spot) {
    const have = attendanceRequests.some((r) => r.employeeId === v.id && r.kind === "remote" && r.fromDate === date && (r.status === "pending" || r.status === "approved"));
    if (!have) {
      const row = await backendJson<{ externalId: string }>("POST", "/api/hrms/attendance/requests", {
        employeeId: v.id, kind: "remote", fromDate: date, toDate: date, payload: { time, lat: spot.lat, lng: spot.lng }, reason: spot.comment || "Remote clock-in",
      });
      await backendJson("POST", "/api/hrms/inbox", {
        kind: "attendance.request", title: `${v.name}: Remote clock-in, ${fmtDay(date)} · ${time.slice(0, 5)}`, body: spot.comment || null,
        ...(await approverFor(v.id)), subjectId: v.id, link: "/inbox", dedupeKey: `attreq:${row.externalId}`,
      });
    }
  }
  revalidatePath("/", "layout");
  return { ok: `Clocked ${io.toLowerCase()} at ${time.slice(0, 5)}` };
}

async function dropRemotePunches(employeeId: string, date: string, _byId: string) {
  const { attendanceDays } = await getTimeLeaveState();
  const cur = attendanceDays.find((d) => d.employeeId === employeeId && d.date === date);
  if (!cur || cur.locked) return;
  const punches = cur.punches.filter((p) => p[2] !== "Remote");
  if (punches.length === cur.punches.length) return;
  const ins = punches.filter((p) => p[1] === "IN").map((p) => p[0]).sort();
  const outs = punches.filter((p) => p[1] === "OUT").map((p) => p[0]).sort();
  await backendJson("PUT", "/api/hrms/attendance/days", {
    employeeId,
    date,
    punches,
    firstIn: ins[0] ?? null,
    lastOut: outs.at(-1) ?? null,
    remark: cur.remark ?? null,
    note: cur.note ?? null,
    source: cur.source,
    locked: Boolean(cur.locked),
  });
}

/* ───────────── Employee requests (approved in the Inbox) ───────────── */

const KIND_NAME: Record<T.AttendanceRequestKind, string> = REQUEST_KIND_NAME;

const Req = z.object({
  employeeId: z.string().min(1),
  kind: z.enum(["regularize", "wfh", "on_duty", "partial_day", "comp_off"]),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  to: z.string().optional(),
  firstIn: z.string().optional(),
  lastOut: z.string().optional(),
  status: z.string().optional(),
  minutes: z.coerce.number().optional(),
  when: z.enum(["late_arrival", "early_leaving", "mid_day"]).optional(),
  portion: z.coerce.number().optional(),
  half: z.enum(["", "First Half", "Second Half"]).optional(),
  reason: z.string().trim().min(3, "Add a reason (at least 3 characters)").max(500),
});

export async function requestAttendance(_: ActState, fd: FormData): Promise<ActState> {
  const v = await requireViewer();
  const p = Req.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form." };
  const a = p.data;
  if (a.employeeId !== v.id) return { error: "Requests are raised by the employee themselves." };
  const today = todayIST();
  const to = a.kind === "wfh" || a.kind === "on_duty" ? a.to || a.from : a.from;
  if (to < a.from) return { error: "The end date must be on or after the start date." };
  if (addDays(a.from, 31) < to) return { error: "One request can cover at most a month." };
  const settings = await getSettings();
  const hol = await getHolidays();
  const isOff = (d: string) => settings.weeklyOffs.includes(dowOf(d)) || hol.set.has(d);
  const payload: Record<string, string | number> = {};
  const [{ attendanceRequests }, policy] = await Promise.all([getTimeLeaveState(), policyFor(v.id)]);
  const prior = attendanceRequests
    .filter((r) => r.employeeId === v.id && r.kind === a.kind && (r.status === "pending" || r.status === "approved"))
    .map((r) => ({ fromDate: r.fromDate, payload: r.payload }));
  let auto = false;

  if (a.kind === "regularize") {
    if (a.from > today) return { error: "You can only regularize past days or today." };
    const bad = checkRegularize(policy, a.from, prior);
    if (bad) return { error: bad };
    const fi = normTime(a.firstIn), lo = normTime(a.lastOut);
    if (!fi || !lo) return { error: "Enter both the in and out time." };
    if (secs(lo)! <= secs(fi)!) return { error: "Out time must be after in time." };
    payload.firstIn = fi; payload.lastOut = lo; payload.status = "Present";
  } else if (a.kind === "wfh" || a.kind === "on_duty") {
    const days: string[] = [];
    for (let d = a.from; d <= to; d = addDays(d, 1)) if (!isOff(d)) days.push(d);
    if (!days.length) return { error: "Those dates are all weekly offs or holidays." };
    if (a.half && to !== a.from) return { error: "Half-day requests cover a single date." };
    const f = fd.get("file");
    const units = a.half ? 0.5 : days.length;
    const chk = checkWork(a.kind === "wfh" ? policy.wfh : policy.od, KIND_NAME[a.kind], { from: a.from, days, units, half: !!a.half, file: !!f && typeof f !== "string" && f.size > 0 }, prior, isOff);
    if ("error" in chk) return chk;
    auto = chk.auto;
    payload.days = units;
    if (a.half) payload.half = a.half;
  } else if (a.kind === "partial_day") {
    if (!a.minutes || a.minutes < 30 || a.minutes > 240) return { error: "Partial day is 30 minutes to 4 hours." };
    payload.minutes = a.minutes; payload.when = a.when ?? "late_arrival";
    const bad = checkPartial(policy, a.from, String(payload.when), a.minutes, prior);
    if (bad) return { error: bad };
  } else if (a.kind === "comp_off") {
    if (!(await compOffType(v.id))) return { error: "Comp off isn't part of your leave plan." };
    if (a.from > today) return { error: "Request comp off after you've worked the day." };
    if (!isOff(a.from)) return { error: "Comp off is only for work done on a weekly off or holiday." };
    payload.portion = a.portion === 0.5 ? 0.5 : 1;
  }

  const dupe = attendanceRequests.some((r) => r.employeeId === v.id && r.kind === a.kind && r.status === "pending" && r.fromDate <= to && r.toDate >= a.from);
  if (dupe) return { error: `You already have a pending ${KIND_NAME[a.kind].toLowerCase()} request for these dates.` };

  if (a.kind === "wfh" || a.kind === "on_duty") {
    const file = await saveUpload(fd.get("file"), v.id);
    if (file && typeof file === "object") return { error: file.error };
    if (file) payload.fileId = file;
  }
  const row = await backendJson<{ externalId: string }>("POST", "/api/hrms/attendance/requests", {
    employeeId: v.id,
    kind: a.kind,
    fromDate: a.from,
    toDate: to,
    payload,
    reason: a.reason,
  });
  if (auto) {
    await applyApproved({ id: row.externalId, employeeId: v.id, kind: a.kind, fromDate: a.from, toDate: to, payload, reason: a.reason }, v.id, "policy");
    await autoClose(`attreq:${row.externalId}`, v.id, "Approved automatically by policy");
    await audit({ actorId: v.id, actorLabel: v.name }, "ATT_APPROVED", "attendance_request", row.externalId, `${KIND_NAME[a.kind]} ${a.from} approved automatically by policy: ${a.reason}`);
    revalidatePath("/", "layout");
    return { ok: `${KIND_NAME[a.kind]} approved. Your policy doesn't need a manager's approval for this one.` };
  }
  const ap = await approverFor(v.id);
  const range = a.from === to ? fmtDay(a.from) : `${fmtDay(a.from)} – ${fmtDay(to)}`;
  const detail = a.kind === "regularize" ? ` · ${String(payload.firstIn).slice(0, 5)}–${String(payload.lastOut).slice(0, 5)}`
    : a.kind === "partial_day" ? ` · ${payload.minutes} min ${String(payload.when).replace("_", " ")}`
    : a.kind === "comp_off" ? ` · ${payload.portion} day` : payload.half ? ` · ${payload.half}` : "";
  await backendJson("POST", "/api/hrms/inbox", {
    kind: "attendance.request", title: `${v.name}: ${KIND_NAME[a.kind]}, ${range}${detail}`, body: a.reason,
    ...ap, subjectId: v.id, link: "/inbox", dedupeKey: `attreq:${row.externalId}`,
  });
  await audit({ actorId: v.id, actorLabel: v.name }, "ATT_REQUESTED", "attendance_request", row.externalId, `${KIND_NAME[a.kind]} ${range}${detail}: ${a.reason}`);
  revalidatePath("/", "layout");
  return { ok: `${KIND_NAME[a.kind]} request sent to your manager.` };
}

export async function cancelAttendanceRequest(fd: FormData): Promise<{ error?: string; ok?: string }> {
  const v = await requireViewer();
  const id = String(fd.get("id") ?? "").trim();
  const { attendanceRequests } = await getTimeLeaveState();
  const r = attendanceRequests.find((x) => x.id === id);
  if (!r || r.employeeId !== v.id || r.status !== "pending") return { error: "Only your own pending requests can be withdrawn." };
  await backendJson("PATCH", `/api/hrms/attendance/requests/${encodeURIComponent(id)}`, { status: "cancelled" });
  if (r.kind === "remote") await dropRemotePunches(v.id, r.fromDate, v.id);
  await autoClose(`attreq:${id}`, v.id, "Withdrawn by employee");
  await audit({ actorId: v.id, actorLabel: v.name }, "ATT_WITHDRAWN", "attendance_request", id, `Withdrew ${KIND_NAME[r.kind]} request ${r.fromDate}`);
  revalidatePath("/", "layout");
  return { ok: "Done" };
}

async function compOffType(employeeId: string) {
  return (await typesFor(employeeId)).find((x) => x.kind === "comp_off") ?? null;
}

async function applyApproved(
  r: Pick<T.AttendanceRequest, "id" | "employeeId" | "kind" | "fromDate" | "toDate" | "payload" | "reason">,
  byId: string,
  byName: string
) {
  const settings = await getSettings();
  const hol = await getHolidays();
  const p = r.payload;
  if (r.kind === "regularize") {
    await upsertDay(r.employeeId, r.fromDate, { firstIn: String(p.firstIn), lastOut: String(p.lastOut), remark: String(p.status || "Present"), note: `${r.reason} — approved by ${byName}`, source: "regularized" }, byId);
  } else if (r.kind === "wfh" || r.kind === "on_duty") {
    for (let d = r.fromDate; d <= r.toDate; d = addDays(d, 1)) {
      if (settings.weeklyOffs.includes(dowOf(d)) || hol.set.has(d)) continue;
      await upsertDay(r.employeeId, d, { remark: `${r.kind === "wfh" ? "WFH" : "On Duty"}${p.half ? ` - ${p.half}` : ""}`, note: r.reason }, byId);
    }
  } else if (r.kind === "comp_off") {
    const co = await compOffType(r.employeeId);
    if (co) {
      await backendJson("POST", "/api/hrms/leave/credits", {
        employeeId: r.employeeId, leaveTypeId: co.id, days: Number(p.portion ?? 1), effectiveOn: r.fromDate,
        expiresOn: addDays(r.fromDate, settings.compOffExpiryDays), reason: `Worked on ${fmtDay(r.fromDate)}: ${r.reason}`, source: "comp_off",
      });
    }
  }
}

export async function decideAttendanceRequest(fd: FormData): Promise<{ error?: string; ok?: string }> {
  const v = await requireViewer();
  const id = String(fd.get("id") ?? "").trim();
  const decision = String(fd.get("decision"));
  const note = String(fd.get("note") || "").trim().slice(0, 500);
  const { attendanceRequests } = await getTimeLeaveState();
  const r = attendanceRequests.find((x) => x.id === id);
  if (!r || r.status !== "pending") return { error: "This request is no longer pending." };
  if (!(await canDecide(v, r.employeeId))) return { error: "You can't decide this request." };
  if (decision === "reject" && !note) return { error: "Add a reason when rejecting." };
  const approve = decision === "approve";

  if (approve) await applyApproved(r, v.id, v.name);
  else if (r.kind === "remote") await dropRemotePunches(r.employeeId, r.fromDate, v.id);
  await backendJson("PATCH", `/api/hrms/attendance/requests/${encodeURIComponent(id)}`, {
    status: approve ? "approved" : "rejected",
    decisionNote: note || undefined,
  });
  await autoClose(`attreq:${id}`, v.id, approve ? "Approved" : `Rejected: ${note}`);
  await audit({ actorId: v.id, actorLabel: v.name }, approve ? "ATT_APPROVED" : "ATT_REJECTED", "attendance_request", id, `${approve ? "Approved" : "Rejected"} ${KIND_NAME[r.kind]} ${r.fromDate}${note ? `: ${note}` : ""}`);
  revalidatePath("/", "layout");
  return { ok: "Done" };
}

/* ───────────── Admin: regularize any day directly ───────────── */

const Reg = z.object({
  employeeId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(REG_STATUSES),
  firstIn: z.string().optional(),
  lastOut: z.string().optional(),
  comment: z.string().trim().min(3, "A comment is required").max(500),
});

export async function adminRegularize(_: ActState, fd: FormData): Promise<ActState> {
  const v = await requirePeopleAdmin();
  const p = Reg.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const a = p.data;
  if (a.date > todayIST()) return { error: "Future days can't be regularized." };
  const fi = normTime(a.firstIn), lo = normTime(a.lastOut);
  if (fi && lo && secs(lo)! <= secs(fi)!) return { error: "Out time must be after in time." };
  const { attendanceDays } = await getTimeLeaveState();
  const before = attendanceDays.find((d) => d.employeeId === a.employeeId && d.date === a.date);
  const keepTimes = a.status === "Present" || a.status.startsWith("Leave -") || a.status === "On Duty";
  await upsertDay(a.employeeId, a.date, {
    firstIn: keepTimes ? fi : null,
    lastOut: keepTimes ? lo : null,
    remark: a.status,
    note: `${a.comment} — ${v.name}, ${fmtDay(todayIST(), { day: "2-digit", month: "short", year: "numeric" })}`,
    source: "regularized",
    locked: 1,
  }, v.id);
  await audit({ actorId: v.id, actorLabel: v.name }, "REGULARIZE", "attendance", `${a.employeeId}:${a.date}`, `Regularized ${a.date} → ${a.status}${fi ? ` ${fi.slice(0, 5)}–${lo?.slice(0, 5) ?? ""}` : ""}: ${a.comment}`, {
    remark: { from: before?.remark ?? null, to: a.status }, firstIn: { from: before?.firstIn ?? null, to: keepTimes ? fi : null }, lastOut: { from: before?.lastOut ?? null, to: keepTimes ? lo : null },
  });
  revalidatePath("/", "layout");
  return { ok: "Day regularized." };
}
