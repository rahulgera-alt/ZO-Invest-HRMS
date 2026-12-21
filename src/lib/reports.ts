import "server-only";
import { and, asc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import { buildDays, KIND_LABEL } from "@/lib/attendance";
import { leaveBalances } from "@/lib/leave";
import { REQUEST_KIND_NAME } from "@/lib/att-constants";
import { hm } from "@/lib/dates";
import { fD, n2 } from "@/lib/fmt";
import { ORG_REPORTS } from "@/lib/org-reports";
import { HIRE_REPORTS } from "@/lib/hire-reports";

/** Keka-style report catalogue. Every report = a date range in, a table (headers + rows) out; the same table is previewed and downloaded. */

export type Table = { headers: string[]; rows: (string | number)[][] };
export type ReportDef = { key: string; name: string; category: Category; desc: string; range: boolean; run: (from: string, to: string) => Promise<Table> };
export type Category = "Attendance Reports" | "Punctuality Reports" | "Attendance Request Reports" | "Leave Reports" | "Employee Reports" | "Onboarding Reports" | "Exit Reports" | "Hiring Reports";
/** Org → Dashboard → Reports. */
export const ORG_CATEGORIES: Category[] = ["Employee Reports", "Hiring Reports", "Onboarding Reports", "Exit Reports"];
export const CATEGORIES: Category[] = ["Attendance Reports", "Punctuality Reports", "Attendance Request Reports", "Leave Reports", "Employee Reports"];

const istDay = (d: Date | null | undefined) => (d ? fD(d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })) : "");
const t5 = (s: string | null | undefined) => (s ? s.slice(0, 5) : "");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

async function staff() {
  const db = await getDb();
  return db.select({ id: t.employees.id, code: t.employees.code, name: t.employees.displayName, doj: t.employees.dateOfJoining, dept: t.departments.name, loc: t.locations.name })
    .from(t.employees).leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id)).leftJoin(t.locations, eq(t.employees.locationId, t.locations.id))
    .where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.code));
}

async function dayRows(from: string, to: string) {
  const ps = await staff();
  const out = [];
  for (const p of ps) {
    const start = p.doj && p.doj > from ? p.doj : from;
    if (start > to) continue;
    out.push({ p, days: (await buildDays(p.id, start, to)).sort((a, b) => a.date.localeCompare(b.date)) });
  }
  return out;
}

async function requests(kinds: t.AttendanceRequestKind[], from: string, to: string): Promise<Table> {
  const db = await getDb();
  const by = alias(t.employees, "by");
  const rows = await db.select({ r: t.attendanceRequests, code: t.employees.code, name: t.employees.displayName, dept: t.departments.name, by: by.displayName })
    .from(t.attendanceRequests).innerJoin(t.employees, eq(t.attendanceRequests.employeeId, t.employees.id))
    .leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id)).leftJoin(by, eq(t.attendanceRequests.decidedById, by.id))
    .where(and(inArray(t.attendanceRequests.kind, kinds), lte(t.attendanceRequests.fromDate, to), gte(t.attendanceRequests.toDate, from)))
    .orderBy(asc(t.attendanceRequests.fromDate));
  return {
    headers: ["Employee number", "Employee", "Department", "Request type", "From", "To", "Reason", "Status", "Requested by", "Requested on", "Approved / rejected by", "Decided on", "Comment"],
    rows: rows.map((x) => [x.code, x.name, x.dept ?? "", REQUEST_KIND_NAME[x.r.kind], fD(x.r.fromDate), fD(x.r.toDate), x.r.reason, cap(x.r.status), x.name, istDay(x.r.createdAt), x.by ?? "", istDay(x.r.decidedAt), x.r.decisionNote ?? ""]),
  };
}

export const REPORTS: ReportDef[] = [
  {
    key: "attendance-status", name: "Attendance Status Report", category: "Attendance Reports", range: true,
    desc: "See if/when an employee was Present/Absent/On Leave/Weekly off, etc. for selected dates.",
    run: async (from, to) => {
      const data = await dayRows(from, to);
      return { headers: ["Employee number", "Employee", "Department", "Date", "Day", "Status", "Remark"],
        rows: data.flatMap(({ p, days }) => days.map((r) => [p.code, p.name, p.dept ?? "", fD(r.date), r.dow, KIND_LABEL[r.kind], r.remark])) };
    },
  },
  {
    key: "daily-performance", name: "Daily Performance", category: "Attendance Reports", range: true,
    desc: "Employees' In time, Out time, Gross & Effective Hours details, for selected dates.",
    run: async (from, to) => {
      const data = await dayRows(from, to);
      return { headers: ["Employee number", "Employee", "Date", "Status", "In time", "Out time", "Gross hours", "Effective hours", "Break", "Late by (min)", "Missing punch"],
        rows: data.flatMap(({ p, days }) => days.filter((r) => r.firstIn || r.lastOut).map((r) => [p.code, p.name, fD(r.date), KIND_LABEL[r.kind], t5(r.firstIn), t5(r.lastOut),
          r.grossMin ? hm(r.grossMin) : "", r.effMin ? hm(r.effMin) : "", r.breakMin ? hm(r.breakMin) : "", r.lateMin || "", r.incomplete ? "Yes" : ""])) };
    },
  },
  {
    key: "monthly-summary", name: "Attendance Summary by Employee", category: "Attendance Reports", range: true,
    desc: "Present, WFH, leave, absent, holidays and attendance % per employee for the selected dates.",
    run: async (from, to) => {
      const data = await dayRows(from, to);
      return { headers: ["Employee number", "Employee", "Department", "Working days", "Present", "WFH / On duty", "Leave", "Absent", "Holidays", "Weekly offs", "Late arrivals", "Attendance %"],
        rows: data.map(({ p, days }) => {
          const c = (k: string[]) => days.filter((r) => k.includes(r.kind)).length;
          const work = days.filter((r) => !["holiday", "woff", "none"].includes(r.kind) && !(r.isToday && r.kind === "today")).length;
          const worked = c(["present", "wfh", "on_duty"]);
          return [p.code, p.name, p.dept ?? "", work, c(["present"]), c(["wfh", "on_duty"]), c(["leave"]), c(["absent"]), c(["holiday"]), c(["woff"]),
            days.filter((r) => r.lateMin && r.lateMin > 0).length, work ? `${((worked / work) * 100).toFixed(1)}%` : ""];
        }) };
    },
  },
  {
    key: "late-arrivals", name: "Late Arrivals", category: "Punctuality Reports", range: true,
    desc: "Every day an employee clocked in after the shift start, with how late they were.",
    run: async (from, to) => {
      const data = await dayRows(from, to);
      return { headers: ["Employee number", "Employee", "Department", "Date", "In time", "Late by (min)"],
        rows: data.flatMap(({ p, days }) => days.filter((r) => r.lateMin && r.lateMin > 0).map((r) => [p.code, p.name, p.dept ?? "", fD(r.date), t5(r.firstIn), r.lateMin!])) };
    },
  },
  {
    key: "punctuality", name: "Punctuality Summary", category: "Punctuality Reports", range: true,
    desc: "On-time vs late days, average in time and average late minutes per employee.",
    run: async (from, to) => {
      const data = await dayRows(from, to);
      return { headers: ["Employee number", "Employee", "Department", "Days clocked in", "On time", "Late", "Avg. in time", "Avg. late (min)"],
        rows: data.map(({ p, days }) => {
          const ins = days.filter((r) => r.firstIn);
          const late = ins.filter((r) => r.lateMin && r.lateMin > 0);
          const avgIn = ins.length ? Math.round(ins.reduce((s, r) => s + Number(r.firstIn!.slice(0, 2)) * 60 + Number(r.firstIn!.slice(3, 5)), 0) / ins.length) : null;
          return [p.code, p.name, p.dept ?? "", ins.length, ins.length - late.length, late.length,
            avgIn === null ? "" : `${String(Math.floor(avgIn / 60)).padStart(2, "0")}:${String(avgIn % 60).padStart(2, "0")}`,
            late.length ? Math.round(late.reduce((s, r) => s + r.lateMin!, 0) / late.length) : ""];
        }) };
    },
  },
  {
    key: "remote-clockins", name: "Remote Clock-ins", category: "Punctuality Reports", range: true,
    desc: "Employees' web punches (In/Out) from the HRMS Web Clock-in, for the selected period.",
    run: async (from, to) => {
      const data = await dayRows(from, to);
      return { headers: ["Employee number", "Employee", "Date", "Punch", "Time", "Type"],
        rows: data.flatMap(({ p, days }) => days.flatMap((r) => r.punches.filter((x) => x[2] === "Web" || x[2] === "Remote").map((x) => [p.code, p.name, fD(r.date), x[1], t5(x[0]), x[2]]))) };
    },
  },
  {
    key: "wfh", name: "Working Remotely (WFH/OD) Requests", category: "Attendance Request Reports", range: true,
    desc: "WFH / On duty requests made by employees for the chosen period and their status.",
    run: (from, to) => requests(["wfh", "on_duty"], from, to),
  },
  {
    key: "regularization", name: "Attendance Regularizations Summary", category: "Attendance Request Reports", range: true,
    desc: "Every regularized day: what it was changed to, why, and which admin or approver did it, plus pending/rejected requests.",
    run: async (from, to) => {
      const db = await getDb();
      const by = alias(t.employees, "by");
      const [days, reqs] = await Promise.all([
        db.select({ d: t.attendanceDays, code: t.employees.code, name: t.employees.displayName, dept: t.departments.name, by: by.displayName })
          .from(t.attendanceDays).innerJoin(t.employees, eq(t.attendanceDays.employeeId, t.employees.id))
          .leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id)).leftJoin(by, eq(t.attendanceDays.updatedById, by.id))
          .where(and(eq(t.attendanceDays.source, "regularized"), gte(t.attendanceDays.date, from), lte(t.attendanceDays.date, to))).orderBy(asc(t.attendanceDays.date)),
        requests(["regularize"], from, to),
      ]);
      const rows: (string | number)[][] = days.map((x) => [x.code, x.name, x.dept ?? "", fD(x.d.date), x.d.remark ?? "", t5(x.d.firstIn), t5(x.d.lastOut), x.d.note ?? "", "Applied", x.by ?? "", istDay(x.d.updatedAt)]);
      for (const r of reqs.rows) if (r[7] !== "Approved") rows.push([r[0], r[1], r[2], r[4], "", "", "", r[6], r[7], r[10], r[11]]);
      return { headers: ["Employee number", "Employee", "Department", "Date", "Changed to", "In time", "Out time", "Reason / comment", "Status", "Regularized by", "Regularized on"], rows };
    },
  },
  {
    key: "all-requests", name: "All Attendance Requests", category: "Attendance Request Reports", range: true,
    desc: "Regularization, WFH, on duty, partial day and comp off requests with approver and status.",
    run: (from, to) => requests(["regularize", "wfh", "on_duty", "partial_day", "comp_off", "remote"], from, to),
  },
  {
    key: "leave", name: "Leave Report", category: "Leave Reports", range: true,
    desc: "Every leave taken: dates, type, reason, requested by, approved by, with the employee's total accrued, taken and balance.",
    run: async (from, to) => {
      const db = await getDb();
      const by = alias(t.employees, "by");
      const cr = alias(t.employees, "cr");
      const ps = await staff();
      const [reqs, bals] = await Promise.all([
        db.select({ r: t.leaveRequests, type: t.leaveTypes.name, typeId: t.leaveTypes.id, code: t.employees.code, name: t.employees.displayName, dept: t.departments.name, by: by.displayName, cr: cr.displayName })
          .from(t.leaveRequests).innerJoin(t.employees, eq(t.leaveRequests.employeeId, t.employees.id)).innerJoin(t.leaveTypes, eq(t.leaveRequests.leaveTypeId, t.leaveTypes.id))
          .leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id)).leftJoin(by, eq(t.leaveRequests.decidedById, by.id)).leftJoin(cr, eq(t.leaveRequests.createdById, cr.id))
          .where(and(lte(t.leaveRequests.fromDate, to), gte(t.leaveRequests.toDate, from))).orderBy(asc(t.leaveRequests.fromDate)),
        Promise.all(ps.map(async (p) => [p.id, await leaveBalances(p.id)] as const)).then((x) => new Map(x)),
      ]);
      const empOf = new Map(ps.map((p) => [p.code, p.id]));
      const balFor = (code: string, typeId: number) => bals.get(empOf.get(code) ?? -1)?.find((b) => b.type.id === typeId);
      const rows: (string | number)[][] = reqs.map((x) => {
        const b = balFor(x.code, x.typeId);
        const unl = b?.type.accrual === "unlimited";
        return [x.code, x.name, x.dept ?? "", x.type, fD(x.r.fromDate), fD(x.r.toDate), n2(Number(x.r.days)), x.r.note ?? "", cap(x.r.status),
          x.cr ?? x.name, istDay(x.r.createdAt), x.by ?? (x.r.status === "recorded" ? "Recorded (no approval)" : ""), istDay(x.r.decidedAt), x.r.decisionNote ?? x.r.cancelNote ?? "",
          b ? (unl ? "Unlimited" : n2(b.accrued)) : "", b ? n2(b.consumed) : "", b ? (unl ? "Unlimited" : n2(b.available)) : ""];
      });
      // Leave marked straight on the attendance sheet (no request), grouped into runs of consecutive days.
      const data = await dayRows(from, to);
      for (const { p, days } of data) {
        const mine = days.filter((r) => r.kind === "leave" && !r.leave);
        let i = 0;
        while (i < mine.length) {
          let j = i;
          while (j + 1 < mine.length && mine[j + 1].date <= addDay(mine[j].date, 3)) j++;
          const el = bals.get(p.id)?.find((b) => b.type.deductsAbsence);
          rows.push([p.code, p.name, p.dept ?? "", el?.type.name ?? "Leave", fD(mine[i].date), fD(mine[j].date), j - i + 1, "Marked on the attendance sheet", "Recorded",
            "Attendance sheet", "", "", "", "", el ? n2(el.accrued) : "", el ? n2(el.consumed) : "", el ? n2(el.available) : ""]);
          i = j + 1;
        }
      }
      return { headers: ["Employee number", "Employee", "Department", "Leave type", "From", "To", "Days", "Reason", "Status", "Requested by", "Requested on", "Approved by", "Approved on", "Approver comment", "Total accrued", "Total taken", "Balance"], rows };
    },
  },
  {
    key: "leave-balance", name: "Leave Balances", category: "Leave Reports", range: false,
    desc: "Accrued, taken, pending and balance for every employee and leave type, as of today.",
    run: async () => {
      const ps = await staff();
      const rows: (string | number)[][] = [];
      for (const p of ps) for (const b of await leaveBalances(p.id)) {
        const unl = b.type.accrual === "unlimited";
        rows.push([p.code, p.name, p.dept ?? "", b.type.name, unl ? "Unlimited" : n2(b.accrued), n2(b.consumed), n2(b.pending), unl ? "Unlimited" : n2(b.available)]);
      }
      return { headers: ["Employee number", "Employee", "Department", "Leave type", "Total accrued", "Total taken", "Pending approval", "Balance"], rows };
    },
  },
  {
    key: "employees", name: "Employee Master", category: "Employee Reports", range: false,
    desc: "Codes, names, department, location and joining dates of all current employees.",
    run: async () => {
      const db = await getDb();
      const mgr = alias(t.employees, "mgr");
      const rows = await db.select({ e: t.employees, dept: t.departments.name, loc: t.locations.name, mgr: mgr.displayName }).from(t.employees)
        .leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id)).leftJoin(t.locations, eq(t.employees.locationId, t.locations.id))
        .leftJoin(mgr, eq(t.employees.managerId, mgr.id)).where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.code));
      return { headers: ["Employee number", "Employee", "Sign-in email", "Job title", "Department", "Location", "Reports to", "Date of joining", "Status"],
        rows: rows.map((x) => [x.e.code, x.e.displayName, x.e.email ?? "", x.e.designation ?? "", x.dept ?? "", x.loc ?? "", x.mgr ?? "", x.e.dateOfJoining ? fD(x.e.dateOfJoining) : "", cap(x.e.status)]) };
    },
  },
];

function addDay(s: string, n: number) {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const reportByKey = (k: string) => REPORTS.find((r) => r.key === k) ?? ORG_REPORTS.find((r) => r.key === k) ?? HIRE_REPORTS.find((r) => r.key === k);
export const orgReports = () => [...REPORTS.filter((r) => r.category === "Employee Reports"), ...ORG_REPORTS, ...HIRE_REPORTS];
export const hireReports = () => HIRE_REPORTS;

const cell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (tb: Table) => "﻿" + [tb.headers, ...tb.rows].map((r) => r.map(cell).join(",")).join("\r\n");
