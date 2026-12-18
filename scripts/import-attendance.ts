/**
 * Phase 2 import: leave types, attendance settings, holidays, daily attendance and HRMS leave requests
 * from data/sheet-attendance.json (snapshot of the Apps Script HRMS Google Sheet).
 *
 *   npm run import:attendance      (re-runnable: rows are upserted, never duplicated)
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();
import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { openDb } from "../src/db/open";
import * as t from "../src/db/schema";
import { addDays, dowOf, DOW, fromDMonY, fromDMY, normTime } from "../src/lib/dates";
import { leaveDates, totalDays, type Session } from "../src/lib/leave-rules";
import { DEFAULT_SETTINGS } from "../src/lib/settings-defaults";

type Snap = {
  source: string;
  attendance: [string, string, string, string, string, string][];
  holidays: [string, string][];
  leaves: { id: string; employee: string; type: string; from: string; fromS: Session; to: string; toS: Session; note: string; status: string; requestedOn: string; actionBy?: string; actionOn?: string; comment?: string }[];
};

const EL_POLICY =
  "Earned Leave is credited upfront at 2.5 days at the start of every month (joining month is prorated). The annual quota is prorated till December. " +
  "Absent days are also deducted from this balance. Leave cannot be applied once the balance is zero or negative. " +
  "Sandwich rule: weekly offs and holidays falling within the leave dates are counted as leave and deducted from the balance " +
  "(e.g. Friday to Monday = 4 days; Friday second half to Monday first half = 3 days).";
const BL_POLICY =
  "Bereavement leave of up to five (5) days in the unfortunate event of the loss of an immediate family member: parents, siblings " +
  "(biological or legally adopted), spouse, parents-in-law and children.";

async function main() {
  const snap = JSON.parse(readFileSync("data/sheet-attendance.json", "utf8")) as Snap;
  const db = await openDb();

  // 1. Leave types
  const types: (typeof t.leaveTypes.$inferInsert)[] = [
    { code: "EL", name: "Earned Leave", accrual: "monthly_upfront", quota: "2.5", deductsAbsence: 1, sandwich: 1, policy: EL_POLICY, sort: 1 },
    { code: "BL", name: "Bereavement Leave", accrual: "annual_fixed", quota: "5", sandwich: 1, policy: BL_POLICY, sort: 2, kind: "incident" },
    { code: "CO", name: "Comp Off", accrual: "credits_only", quota: "0", sandwich: 0, policy: "Earned by working on a weekly off or holiday (approved comp-off request). Each credit expires 90 days after the day worked.", sort: 3, kind: "comp_off" },
    { code: "UL", name: "Unpaid Leave", accrual: "unlimited", quota: "0", paid: 0, sandwich: 1, policy: "Leave without pay once paid balances are used up. Deducted from salary.", sort: 4, kind: "unpaid" },
  ];
  for (const ty of types) {
    await db.insert(t.leaveTypes).values(ty).onConflictDoNothing({ target: t.leaveTypes.code });
  }
  const [plan] = await db.select().from(t.leavePlans).where(eq(t.leavePlans.isDefault, 1));
  if (plan) for (const x of await db.select().from(t.leaveTypes)) {
    await db.insert(t.leavePlanTypes).values({
      planId: plan.id, leaveTypeId: x.id, configured: 1, accrual: x.accrual, quota: x.quota, deductsAbsence: x.deductsAbsence, sandwich: x.sandwich,
      allowHalfDay: x.allowHalfDay, allowNegative: x.allowNegative, requiresApproval: x.requiresApproval, yearEnd: x.accrual === "monthly_upfront" ? "carry" : "reset",
    }).onConflictDoNothing();
  }
  const typeByName = new Map((await db.select().from(t.leaveTypes)).map((x) => [x.name, x]));

  // 2. Settings
  await db.insert(t.settings).values({ key: "attendance", value: DEFAULT_SETTINGS }).onConflictDoNothing();

  // 3. Holidays
  for (const [d, name] of snap.holidays) {
    const date = fromDMY(d);
    if (date) await db.insert(t.holidays).values({ date, name }).onConflictDoUpdate({ target: t.holidays.date, set: { name } });
  }

  // 4. Employees by sheet name
  const emps = await db.select().from(t.employees);
  const byName = new Map(emps.map((e) => [String((e.meta as Record<string, unknown>).sheetName ?? e.displayName), e]));

  // 5. Attendance
  let n = 0, shifted = 0;
  for (const [name, rawDate, day, inT, outT, remark] of snap.attendance) {
    const emp = byName.get(name);
    let date = fromDMonY(rawDate);
    if (!emp || !date) continue;
    // Rows the Apps Script wrote into Dec-26 display one day early (sheet vs script time zone). The weekday column is right.
    if (day && DOW[dowOf(date)] !== day && DOW[dowOf(addDays(date, 1))] === day) { date = addDays(date, 1); shifted++; }
    if (emp.dateOfJoining && date < emp.dateOfJoining) continue;
    const firstIn = normTime(inT), lastOut = normTime(outT);
    if (!firstIn && !lastOut && !remark) continue;
    await db.insert(t.attendanceDays).values({ employeeId: emp.id, date, firstIn, lastOut, remark: remark || null, source: "sheet" })
      .onConflictDoUpdate({ target: [t.attendanceDays.employeeId, t.attendanceDays.date], set: { firstIn, lastOut, remark: remark || null }, where: sql`${t.attendanceDays.locked} = 0 and ${t.attendanceDays.source} = 'sheet'` });
    n++;
  }

  // 6. Leave requests made in the Apps Script HRMS
  const hol = new Set(snap.holidays.map(([d]) => fromDMY(d)!).filter(Boolean));
  let lv = 0;
  for (const l of snap.leaves) {
    const emp = byName.get(l.employee);
    const type = typeByName.get(l.type);
    if (!emp || !type) continue;
    const dates = leaveDates(l.from, l.to, l.fromS, l.toS, hol, DEFAULT_SETTINGS.weeklyOffs, !!type.sandwich);
    const status = l.status === "Approved" ? "recorded" : l.status === "Rejected" ? "rejected" : l.status === "Cancelled" ? "cancelled" : "pending";
    // Sheet "Action By / Action On / Comment" → who decided and when ("Self-recorded" is not a real comment).
    const actor = l.actionBy ? byName.get(l.actionBy) : undefined;
    const decision = {
      decidedById: actor?.id ?? null,
      decidedAt: l.actionOn ? new Date(l.actionOn.replace(" ", "T") + "+05:30") : null,
      decisionNote: l.comment && l.comment !== "Self-recorded" ? l.comment : null,
    };
    const exists = await db.select({ id: t.leaveRequests.id }).from(t.leaveRequests).where(eq(t.leaveRequests.legacyId, l.id));
    if (exists.length) {
      await db.update(t.leaveRequests).set(decision).where(eq(t.leaveRequests.id, exists[0].id));
      continue;
    }
    await db.insert(t.leaveRequests).values({
      employeeId: emp.id, leaveTypeId: type.id, fromDate: l.from, fromSession: l.fromS, toDate: l.to, toSession: l.toS,
      days: String(totalDays(dates)), dates, note: l.note || null, status, createdById: emp.id,
      createdAt: new Date(l.requestedOn.replace(" ", "T") + "+05:30"), legacyId: l.id, ...decision,
    });
    lv++;
  }

  await db.insert(t.auditLog).values({ actorLabel: "Sheet import", action: "IMPORT", entity: "attendance", summary: `Imported ${n} attendance days, ${snap.holidays.length} holidays, ${lv} leave requests from ${snap.source}` });
  console.log(`Attendance days: ${n} (${shifted} Dec rows re-dated by one day), holidays: ${snap.holidays.length}, leave requests: ${lv}.`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
