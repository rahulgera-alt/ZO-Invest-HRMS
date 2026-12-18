"use server";
import { revalidatePath } from "next/cache";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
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

/** Insert or update one attendance day. `locked` days (admin-regularized) are only changed by admins. */
async function upsertDay(employeeId: number, date: string, set: Partial<typeof t.attendanceDays.$inferInsert>, byId: number) {
  const db = await getDb();
  const [cur] = await db.select().from(t.attendanceDays).where(and(eq(t.attendanceDays.employeeId, employeeId), eq(t.attendanceDays.date, date)));
  if (cur) {
    await db.update(t.attendanceDays).set({ ...set, updatedById: byId, updatedAt: new Date() }).where(eq(t.attendanceDays.id, cur.id));
    return cur;
  }
  await db.insert(t.attendanceDays).values({ employeeId, date, source: "request", ...set, updatedById: byId });
  return null;
}

/* ───────────── Web clock-in / out ───────────── */

const Spot = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), comment: z.string().trim().max(300).optional() });

/** Clock in/out from the browser. What's allowed (and whether a location is needed) comes from the person's time tracking policy. */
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
  const db = await getDb();
  const date = todayIST();
  const time = nowTimeIST();
  const [cur] = await db.select().from(t.attendanceDays).where(and(eq(t.attendanceDays.employeeId, v.id), eq(t.attendanceDays.date, date)));
  const punches: Punch[] = [...(cur?.punches ?? [])];
  const last = [...punches].sort((a, b) => a[0].localeCompare(b[0])).at(-1);
  const io: "IN" | "OUT" = last?.[1] === "IN" ? "OUT" : "IN";
  punches.push([time, io, remote ? "Remote" : "Web"]);
  const ins = punches.filter((p) => p[1] === "IN").map((p) => p[0]).sort();
  const outs = punches.filter((p) => p[1] === "OUT").map((p) => p[0]).sort();
  const firstIn = cur?.firstIn && (!ins[0] || cur.firstIn < ins[0]) ? cur.firstIn : ins[0] ?? null;
  const lastOut = outs.at(-1) && (!cur?.lastOut || outs.at(-1)! > cur.lastOut) ? outs.at(-1)! : cur?.lastOut ?? null;
  if (cur) {
    await db.update(t.attendanceDays).set({ punches, firstIn, lastOut, source: cur.locked ? cur.source : "web", updatedById: v.id, updatedAt: new Date() }).where(eq(t.attendanceDays.id, cur.id));
  } else {
    await db.insert(t.attendanceDays).values({ employeeId: v.id, date, punches, firstIn, lastOut, source: "web", updatedById: v.id });
  }
  const where = spot ? ` from ${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}${spot.comment ? `: ${spot.comment}` : ""}` : "";
  await audit({ actorId: v.id, actorLabel: v.name }, io === "IN" ? "CLOCK_IN" : "CLOCK_OUT", "attendance", `${v.id}:${date}`, `${remote ? "Remote" : "Web"} clock-${io.toLowerCase()} at ${time.slice(0, 5)}${where}`);

  // Only the first remote clock-in of the day goes for approval; a rejection removes that day's remote punches.
  if (remote && access.approval && spot) {
    const [have] = await db.select({ id: t.attendanceRequests.id }).from(t.attendanceRequests).where(and(
      eq(t.attendanceRequests.employeeId, v.id), eq(t.attendanceRequests.kind, "remote"), eq(t.attendanceRequests.fromDate, date), inArray(t.attendanceRequests.status, ["pending", "approved"])));
    if (!have) {
      const [row] = await db.insert(t.attendanceRequests).values({
        employeeId: v.id, kind: "remote", fromDate: date, toDate: date, payload: { time, lat: spot.lat, lng: spot.lng }, reason: spot.comment || "Remote clock-in",
      }).returning();
      await db.insert(t.inboxItems).values({
        kind: "attendance.request", title: `${v.name}: Remote clock-in, ${fmtDay(date)} · ${time.slice(0, 5)}`, body: spot.comment || null,
        ...(await approverFor(v.id)), subjectId: v.id, link: "/inbox", dedupeKey: `attreq:${row.id}`,
      });
    }
  }
  revalidatePath("/", "layout");
  return { ok: `Clocked ${io.toLowerCase()} at ${time.slice(0, 5)}` };
}

/** Take a day's remote punches out again (rejected or withdrawn) and work out first in / last out from what's left. */
async function dropRemotePunches(employeeId: number, date: string, byId: number) {
  const db = await getDb();
  const [cur] = await db.select().from(t.attendanceDays).where(and(eq(t.attendanceDays.employeeId, employeeId), eq(t.attendanceDays.date, date)));
  if (!cur || cur.locked) return;
  const punches = cur.punches.filter((p) => p[2] !== "Remote");
  if (punches.length === cur.punches.length) return;
  const ins = punches.filter((p) => p[1] === "IN").map((p) => p[0]).sort();
  const outs = punches.filter((p) => p[1] === "OUT").map((p) => p[0]).sort();
  await db.update(t.attendanceDays).set({ punches, firstIn: ins[0] ?? null, lastOut: outs.at(-1) ?? null, updatedById: byId, updatedAt: new Date() }).where(eq(t.attendanceDays.id, cur.id));
}

/* ───────────── Employee requests (approved in the Inbox) ───────────── */

const KIND_NAME: Record<t.AttendanceRequestKind, string> = REQUEST_KIND_NAME;

const Req = z.object({
  employeeId: z.coerce.number().int().positive(),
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
  const db = await getDb();
  const policy = await policyFor(v.id);
  const prior = await db.select({ fromDate: t.attendanceRequests.fromDate, payload: t.attendanceRequests.payload }).from(t.attendanceRequests).where(and(
    eq(t.attendanceRequests.employeeId, v.id), eq(t.attendanceRequests.kind, a.kind), inArray(t.attendanceRequests.status, ["pending", "approved"])));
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

  const dupe = await db.select({ id: t.attendanceRequests.id }).from(t.attendanceRequests).where(and(
    eq(t.attendanceRequests.employeeId, v.id), eq(t.attendanceRequests.kind, a.kind), eq(t.attendanceRequests.status, "pending"),
    lte(t.attendanceRequests.fromDate, to), gte(t.attendanceRequests.toDate, a.from)));
  if (dupe.length) return { error: `You already have a pending ${KIND_NAME[a.kind].toLowerCase()} request for these dates.` };

  if (a.kind === "wfh" || a.kind === "on_duty") {
    const file = await saveUpload(fd.get("file"), v.id);
    if (file && typeof file === "object") return { error: file.error };
    if (file) payload.fileId = file;
  }
  const [row] = await db.insert(t.attendanceRequests).values({
    employeeId: v.id, kind: a.kind, fromDate: a.from, toDate: to, payload, reason: a.reason,
    ...(auto ? { status: "approved" as const, decidedAt: new Date(), decisionNote: "Approved automatically by policy" } : {}),
  }).returning();
  if (auto) {
    await applyApproved(row, v.id, "policy");
    await audit({ actorId: v.id, actorLabel: v.name }, "ATT_APPROVED", "attendance_request", row.id, `${KIND_NAME[a.kind]} ${a.from} approved automatically by policy: ${a.reason}`);
    revalidatePath("/", "layout");
    return { ok: `${KIND_NAME[a.kind]} approved. Your policy doesn't need a manager's approval for this one.` };
  }
  const ap = await approverFor(v.id);
  const range = a.from === to ? fmtDay(a.from) : `${fmtDay(a.from)} – ${fmtDay(to)}`;
  const detail = a.kind === "regularize" ? ` · ${String(payload.firstIn).slice(0, 5)}–${String(payload.lastOut).slice(0, 5)}`
    : a.kind === "partial_day" ? ` · ${payload.minutes} min ${String(payload.when).replace("_", " ")}`
    : a.kind === "comp_off" ? ` · ${payload.portion} day` : payload.half ? ` · ${payload.half}` : "";
  await db.insert(t.inboxItems).values({
    kind: "attendance.request", title: `${v.name}: ${KIND_NAME[a.kind]}, ${range}${detail}`, body: a.reason,
    ...ap, subjectId: v.id, link: "/inbox", dedupeKey: `attreq:${row.id}`,
  });
  await audit({ actorId: v.id, actorLabel: v.name }, "ATT_REQUESTED", "attendance_request", row.id, `${KIND_NAME[a.kind]} ${range}${detail}: ${a.reason}`);
  revalidatePath("/", "layout");
  return { ok: `${KIND_NAME[a.kind]} request sent to your manager.` };
}

export async function cancelAttendanceRequest(fd: FormData): Promise<{ error?: string; ok?: string }> {
  const v = await requireViewer();
  const id = Number(fd.get("id"));
  const db = await getDb();
  const [r] = await db.select().from(t.attendanceRequests).where(eq(t.attendanceRequests.id, id));
  if (!r || r.employeeId !== v.id || r.status !== "pending") return { error: "Only your own pending requests can be withdrawn." };
  await db.update(t.attendanceRequests).set({ status: "cancelled" }).where(eq(t.attendanceRequests.id, id));
  if (r.kind === "remote") await dropRemotePunches(v.id, r.fromDate, v.id);
  await autoClose(`attreq:${id}`, v.id, "Withdrawn by employee");
  await audit({ actorId: v.id, actorLabel: v.name }, "ATT_WITHDRAWN", "attendance_request", id, `Withdrew ${KIND_NAME[r.kind]} request ${r.fromDate}`);
  revalidatePath("/", "layout");
  return { ok: "Done" };
}

/** The comp off leave type in this person's leave plan, if it has one. */
async function compOffType(employeeId: number) {
  return (await typesFor(employeeId)).find((x) => x.kind === "comp_off") ?? null;
}

/** Write an approved request into the attendance day(s) it covers. */
async function applyApproved(r: t.AttendanceRequest, byId: number, byName: string) {
  const db = await getDb();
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
      await db.insert(t.leaveCredits).values({
        employeeId: r.employeeId, leaveTypeId: co.id, days: String(p.portion ?? 1), effectiveOn: r.fromDate,
        expiresOn: addDays(r.fromDate, settings.compOffExpiryDays), reason: `Worked on ${fmtDay(r.fromDate)}: ${r.reason}`, source: "comp_off", createdById: byId,
      });
    }
  }
}

export async function decideAttendanceRequest(fd: FormData): Promise<{ error?: string; ok?: string }> {
  const v = await requireViewer();
  const id = Number(fd.get("id"));
  const decision = String(fd.get("decision"));
  const note = String(fd.get("note") || "").trim().slice(0, 500);
  const db = await getDb();
  const [r] = await db.select().from(t.attendanceRequests).where(eq(t.attendanceRequests.id, id));
  if (!r || r.status !== "pending") return { error: "This request is no longer pending." };
  if (!(await canDecide(v, r.employeeId))) return { error: "You can't decide this request." };
  if (decision === "reject" && !note) return { error: "Add a reason when rejecting." };
  const approve = decision === "approve";

  if (approve) await applyApproved(r, v.id, v.name);
  else if (r.kind === "remote") await dropRemotePunches(r.employeeId, r.fromDate, v.id);
  await db.update(t.attendanceRequests).set({ status: approve ? "approved" : "rejected", decidedById: v.id, decidedAt: new Date(), decisionNote: note || null }).where(eq(t.attendanceRequests.id, id));
  await autoClose(`attreq:${id}`, v.id, approve ? "Approved" : `Rejected: ${note}`);
  await audit({ actorId: v.id, actorLabel: v.name }, approve ? "ATT_APPROVED" : "ATT_REJECTED", "attendance_request", id, `${approve ? "Approved" : "Rejected"} ${KIND_NAME[r.kind]} ${r.fromDate}${note ? `: ${note}` : ""}`);
  revalidatePath("/", "layout");
  return { ok: "Done" };
}

/* ───────────── Admin: regularize any day directly ───────────── */

const Reg = z.object({
  employeeId: z.coerce.number().int().positive(),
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
  const db = await getDb();
  const [before] = await db.select().from(t.attendanceDays).where(and(eq(t.attendanceDays.employeeId, a.employeeId), eq(t.attendanceDays.date, a.date)));
  const keepTimes = a.status === "Present" || a.status.startsWith("Leave -") || a.status === "On Duty";
  await upsertDay(a.employeeId, a.date, {
    firstIn: keepTimes ? fi : null, lastOut: keepTimes ? lo : null, remark: a.status,
    note: `${a.comment} — ${v.name}, ${fmtDay(todayIST(), { day: "2-digit", month: "short", year: "numeric" })}`, source: "regularized", locked: 1,
  }, v.id);
  await audit({ actorId: v.id, actorLabel: v.name }, "REGULARIZE", "attendance", `${a.employeeId}:${a.date}`, `Regularized ${a.date} → ${a.status}${fi ? ` ${fi.slice(0, 5)}–${lo?.slice(0, 5) ?? ""}` : ""}: ${a.comment}`, {
    remark: { from: before?.remark ?? null, to: a.status }, firstIn: { from: before?.firstIn ?? null, to: keepTimes ? fi : null }, lastOut: { from: before?.lastOut ?? null, to: keepTimes ? lo : null },
  });
  revalidatePath("/", "layout");
  return { ok: "Day regularized." };
}

