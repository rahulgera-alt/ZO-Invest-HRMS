"use server";
import { revalidatePath } from "next/cache";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { approverFor, canDecide } from "@/lib/access";
import { audit } from "@/lib/audit";
import { autoClose } from "@/lib/inbox";
import { leaveBalances, typesFor } from "@/lib/leave";
import { getHolidays, getSettings } from "@/lib/settings";
import { leaveDates, totalDays, round2 } from "@/lib/leave-rules";
import { addDays, fmtDay, todayIST } from "@/lib/dates";

export type LeaveState = { ok?: string; error?: string; detail?: string } | undefined;

const Apply = z.object({
  employeeId: z.coerce.number().int().positive(),
  leaveTypeId: z.coerce.number().int().positive(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date"),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick an end date"),
  fromSession: z.enum(["First Half", "Second Half"]),
  toSession: z.enum(["First Half", "Second Half"]),
  note: z.string().trim().min(3, "Add a short note (at least 3 characters)").max(1000),
});

export async function applyLeave(_: LeaveState, fd: FormData): Promise<LeaveState> {
  const v = await requireViewer();
  const p = Apply.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form." };
  const a = p.data;
  if (a.employeeId !== v.id && !v.isPeopleAdmin) return { error: "You can only apply leave for yourself." };

  const db = await getDb();
  const [[emp], types, settings, hol] = await Promise.all([
    db.select().from(t.employees).where(eq(t.employees.id, a.employeeId)),
    typesFor(a.employeeId),
    getSettings(),
    getHolidays(),
  ]);
  if (!emp || emp.status === "exited") return { error: "Employee not found." };
  const type = types.find((x) => x.id === a.leaveTypeId);
  if (!type) return { error: "That leave type isn't in this employee's leave plan." };

  const today = todayIST();
  if (a.to < a.from) return { error: "The end date must be on or after the start date." };
  if (emp.dateOfJoining && a.from < emp.dateOfJoining) return { error: "Leave can't start before the date of joining." };
  if (!v.isPeopleAdmin && a.from < addDays(today, -60)) return { error: "Leave older than 60 days can only be added by HR." };
  if (a.to > addDays(today, 365)) return { error: "Leave can be applied up to one year ahead." };
  if (addDays(a.from, 60) < a.to) return { error: "A single request can cover at most 60 days." };

  let dates;
  try {
    dates = leaveDates(a.from, a.to, a.fromSession, a.toSession, hol.set, settings.weeklyOffs, !!type.sandwich);
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (!dates.some((d) => !d.off)) return { error: "These dates are all weekly offs or holidays. Pick at least one working day." };
  if (!type.allowHalfDay && dates.some((d) => d.portion === 0.5)) return { error: `${type.name} can't be taken as half days.` };
  const days = totalDays(dates);

  // Overlap with another active request
  const clash = await db.select().from(t.leaveRequests).where(and(
    eq(t.leaveRequests.employeeId, emp.id), inArray(t.leaveRequests.status, ["recorded", "approved", "pending"]),
    lte(t.leaveRequests.fromDate, a.to), gte(t.leaveRequests.toDate, a.from),
  ));
  const wanted = new Set(dates.map((d) => d.date));
  const overlap = clash.flatMap((r) => r.dates.filter((d) => wanted.has(d.date) && d.portion > 0).map((d) => d.date));
  if (overlap.length) return { error: `Leave already exists on ${overlap.slice(0, 3).map((d) => fmtDay(d)).join(", ")}. Cancel it first.` };

  if (!type.allowNegative && type.accrual !== "unlimited") {
    const bal = (await leaveBalances(emp.id)).find((b) => b.type.id === type.id);
    const available = bal?.available ?? 0;
    if (available - days < 0) {
      return { error: `Only ${round2(Math.max(0, available))} day(s) of ${type.name} available; this request needs ${days}.` };
    }
  }

  const status = type.requiresApproval ? "pending" : "recorded";
  const [row] = await db.insert(t.leaveRequests).values({
    employeeId: emp.id, leaveTypeId: type.id, fromDate: a.from, fromSession: a.fromSession, toDate: a.to, toSession: a.toSession,
    days: String(days), dates, note: a.note, status, createdById: v.id,
  }).returning();

  const offs = dates.filter((d) => d.off && d.portion > 0).length;
  const range = a.from === a.to ? fmtDay(a.from) : `${fmtDay(a.from)} – ${fmtDay(a.to)}`;
  if (status === "pending") {
    const ap = await approverFor(emp.id);
    await db.insert(t.inboxItems).values({
      kind: "leave.approval", title: `${emp.displayName}: ${type.name}, ${range} (${days} day${days === 1 ? "" : "s"})`,
      body: a.note, ...ap, subjectId: emp.id, link: `/inbox`, dedupeKey: `leave:${row.id}`,
    });
  }
  await audit({ actorId: v.id, actorLabel: v.name }, status === "pending" ? "LEAVE_REQUESTED" : "LEAVE_RECORDED", "leave", row.id,
    `${emp.displayName}: ${type.name} ${range}, ${days} day(s)${offs ? ` incl. ${offs} weekly off/holiday` : ""}${v.id !== emp.id ? " (added by " + v.name + ")" : ""}`);
  revalidatePath("/", "layout");
  return status === "pending"
    ? { ok: "Leave requested", detail: `Sent to your manager for approval. ${days} day(s), ${range}.` }
    : { ok: "Your leave is recorded", detail: `${days} day(s), ${range}. Seek approval from your manager on mail as well.` };
}

const Cancel = z.object({ id: z.coerce.number().int().positive(), note: z.string().trim().min(3, "Add a reason for cancelling").max(500) });

export async function cancelLeave(_: LeaveState, fd: FormData): Promise<LeaveState> {
  const v = await requireViewer();
  const p = Cancel.safeParse(Object.fromEntries(fd));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const db = await getDb();
  const [r] = await db.select().from(t.leaveRequests).where(eq(t.leaveRequests.id, p.data.id));
  if (!r) return { error: "Leave not found." };
  if (r.employeeId !== v.id && !v.isPeopleAdmin) return { error: "You can only cancel your own leave." };
  if (!["recorded", "approved", "pending"].includes(r.status)) return { error: "This leave is already closed." };
  await db.update(t.leaveRequests).set({ status: "cancelled", cancelledById: v.id, cancelledAt: new Date(), cancelNote: p.data.note }).where(eq(t.leaveRequests.id, r.id));
  await autoClose(`leave:${r.id}`, v.id, "Cancelled by employee");
  await audit({ actorId: v.id, actorLabel: v.name }, "LEAVE_CANCELLED", "leave", r.id, `Cancelled leave ${r.fromDate} → ${r.toDate} (${r.days} day(s)): ${p.data.note}`);
  revalidatePath("/", "layout");
  return { ok: "Leave cancelled", detail: "The days are back in your balance." };
}

const Decide = z.object({ id: z.coerce.number().int().positive(), decision: z.enum(["approve", "reject"]), note: z.string().trim().max(500).optional() });

export async function decideLeave(fd: FormData): Promise<{ error?: string; ok?: string }> {
  const v = await requireViewer();
  const p = Decide.parse({ id: fd.get("id"), decision: fd.get("decision"), note: fd.get("note") || undefined });
  const db = await getDb();
  const [r] = await db.select().from(t.leaveRequests).where(eq(t.leaveRequests.id, p.id));
  if (!r || r.status !== "pending") return { error: "This request is no longer pending." };
  if (!(await canDecide(v, r.employeeId))) return { error: "You can't decide this request." };
  if (p.decision === "reject" && !p.note) return { error: "Add a reason when rejecting." };
  const status = p.decision === "approve" ? "approved" : "rejected";
  await db.update(t.leaveRequests).set({ status, decidedById: v.id, decidedAt: new Date(), decisionNote: p.note ?? null }).where(eq(t.leaveRequests.id, r.id));
  await autoClose(`leave:${r.id}`, v.id, p.decision === "approve" ? "Approved" : `Rejected: ${p.note}`);
  await audit({ actorId: v.id, actorLabel: v.name }, status === "approved" ? "LEAVE_APPROVED" : "LEAVE_REJECTED", "leave", r.id, `${status} leave ${r.fromDate} → ${r.toDate}${p.note ? `: ${p.note}` : ""}`);
  revalidatePath("/", "layout");
  return { ok: "Done" };
}
