import "server-only";
import { and, asc, desc, eq, gte, inArray, like, lte, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import { listExits, tasksFor } from "@/lib/exits";
import { listCandidates, onboardingTasksFor } from "@/lib/onboarding";
import { OWNER, SURVEY, TASK_STATUS } from "@/lib/exit-rules";
import { STAGE } from "@/lib/onboarding-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import type { ReportDef } from "@/lib/reports";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");
const ist = (d: Date | null | undefined) => (d ? fD(d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })) : "");
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const tenure = (doj: string | null, end: string) => {
  if (!doj) return "";
  const m = Math.max(0, Math.floor(days(doj, end) / 30.44));
  return m < 12 ? `${m} mo` : `${Math.floor(m / 12)} y ${m % 12} mo`;
};

async function people(where = ne(t.employees.status, "exited")) {
  const db = await getDb();
  const mgr = alias(t.employees, "mgr");
  return db.select({ e: t.employees, dept: t.departments.name, loc: t.locations.name, mgr: mgr.displayName, cred: t.credentials.updatedAt, last: t.credentials.lastLoginAt }).from(t.employees)
    .leftJoin(t.departments, eq(t.employees.departmentId, t.departments.id)).leftJoin(t.locations, eq(t.employees.locationId, t.locations.id))
    .leftJoin(mgr, eq(t.employees.managerId, mgr.id)).leftJoin(t.credentials, eq(t.credentials.employeeId, t.employees.id))
    .where(where).orderBy(asc(t.employees.code));
}

/** Keka registration status: no sign-in email = not invited; email + password but never signed in = yet to register. */
export const regStatus = (x: { e: { email: string | null }; cred: Date | null; last: Date | null }) =>
  !x.e.email ? "Not invited" : x.cred && x.last ? "Registered" : "Yet to register";

const exitCols = ["Employee number", "Employee", "Department", "Location", "Date of joining", "Exit type", "Requested by", "Reason", "Notice date", "Last working day", "Tenure", "Status", "Eligible for rehire", "Full & final"];
const exitRow = (r: Awaited<ReturnType<typeof listExits>>[number]) => [
  r.code, r.name, r.dept ?? "", r.loc ?? "", r.doj ? fD(r.doj) : "", cap(r.x.type), r.x.requestedById === r.x.employeeId ? "Employee" : r.by ?? "HR",
  r.x.reason, fD(r.x.noticeDate), fD(r.x.lastWorkingDay), tenure(r.doj, r.x.lastWorkingDay), cap(r.x.status), cap(r.x.rehire),
  r.x.fnfStatus === "settled" ? `Settled ${r.x.fnfSettledOn ? fD(r.x.fnfSettledOn) : ""}` : "Pending",
];

export const ORG_REPORTS: ReportDef[] = [
  {
    key: "all-employees", name: "All employees", category: "Employee Reports", range: false,
    desc: "Everyone on record, including people who have left, with status and exit date.",
    run: async () => {
      const rows = await people(ne(t.employees.id, 0));
      return { headers: ["Employee number", "Employee", "Job title", "Department", "Location", "Reports to", "Employment type", "Date of joining", "Status", "Exit date"],
        rows: rows.map((x) => [x.e.code, x.e.displayName, x.e.designation ?? "", x.dept ?? "", x.loc ?? "", x.mgr ?? "", cap(x.e.employmentType), x.e.dateOfJoining ? fD(x.e.dateOfJoining) : "", cap(x.e.status), x.e.exitDate ? fD(x.e.exitDate) : ""]) };
    },
  },
  {
    key: "registered", name: "Registered employees", category: "Employee Reports", range: false,
    desc: "Who can sign in: registered, yet to register (password set, never signed in) or not invited (no sign-in email).",
    run: async () => {
      const rows = await people();
      return { headers: ["Employee number", "Employee", "Sign-in email", "Registration status", "Last signed in"],
        rows: rows.map((x) => [x.e.code, x.e.displayName, x.e.email ?? "", regStatus(x), ist(x.last)]) };
    },
  },
  {
    key: "incomplete-profiles", name: "Incomplete profiles", category: "Employee Reports", range: false,
    desc: "Current employees with key profile fields missing, and which ones.",
    run: async () => {
      const rows = await people();
      const need: [string, (x: (typeof rows)[number]) => unknown][] = [["Sign-in email", (x) => x.e.email], ["Mobile", (x) => x.e.phone], ["Job title", (x) => x.e.designation], ["Department", (x) => x.e.departmentId], ["Reporting manager", (x) => x.e.managerId], ["Date of joining", (x) => x.e.dateOfJoining], ["Date of birth", (x) => x.e.dateOfBirth], ["Gender", (x) => x.e.gender]];
      return { headers: ["Employee number", "Employee", "Missing fields", "Count"],
        rows: rows.map((x) => { const miss = need.filter(([, f]) => !f(x)).map(([n]) => n); return [x.e.code, x.e.displayName, miss.join(", "), miss.length] as (string | number)[]; }).filter((r) => Number(r[3]) > 0) };
    },
  },
  {
    key: "probation", name: "Employees in probation", category: "Employee Reports", range: false,
    desc: "Employees whose status is Probation, with joining date and tenure.",
    run: async () => {
      const rows = await people(eq(t.employees.status, "probation"));
      return { headers: ["Employee number", "Employee", "Department", "Reports to", "Date of joining", "Tenure"], rows: rows.map((x) => [x.e.code, x.e.displayName, x.dept ?? "", x.mgr ?? "", x.e.dateOfJoining ? fD(x.e.dateOfJoining) : "", tenure(x.e.dateOfJoining, todayIST())]) };
    },
  },
  {
    key: "notice-period", name: "Employees in notice period", category: "Employee Reports", range: false,
    desc: "Everyone serving notice: notice date, last working day, days left and exit task progress.",
    run: async () => {
      const rows = await listExits(eq(t.exits.status, "in_progress"));
      const tasks = await tasksFor(rows.map((r) => r.x.id));
      const today = todayIST();
      return { headers: ["Employee number", "Employee", "Department", "Reports to", "Exit type", "Reason", "Notice date", "Last working day", "Days left", "Exit tasks done"],
        rows: rows.map((r) => { const tk = tasks.filter((k) => k.task.exitId === r.x.id); return [r.code, r.name, r.dept ?? "", r.manager ?? "", cap(r.x.type), r.x.reason, fD(r.x.noticeDate), fD(r.x.lastWorkingDay), Math.max(0, days(today, r.x.lastWorkingDay)), `${tk.filter((k) => k.task.status === "done").length}/${tk.length}`]; }) };
    },
  },
  {
    key: "new-hires", name: "New hires", category: "Onboarding Reports", range: true,
    desc: "Employees who joined (or are due to join) in the selected dates.",
    run: async (from, to) => {
      const rows = await people(and(gte(t.employees.dateOfJoining, from), lte(t.employees.dateOfJoining, to))!);
      return { headers: ["Employee number", "Employee", "Job title", "Department", "Location", "Reports to", "Date of joining", "Status", "Sign-in"],
        rows: rows.map((x) => [x.e.code, x.e.displayName, x.e.designation ?? "", x.dept ?? "", x.loc ?? "", x.mgr ?? "", x.e.dateOfJoining ? fD(x.e.dateOfJoining) : "", cap(x.e.status), regStatus(x)]) };
    },
  },
  {
    key: "preboarding", name: "Preboarding candidates", category: "Onboarding Reports", range: false,
    desc: "Every candidate: stage, offer, joining date and documents collected.",
    run: async () => {
      const rows = await listCandidates();
      return { headers: ["Candidate", "Email", "Job title", "Department", "Stage", "CTC", "Joining date", "Offer released", "Responded", "Required documents verified", "Documents uploaded"],
        rows: rows.map(({ c, dept }) => [`${c.firstName} ${c.lastName}`.trim(), c.email, c.designation ?? "", dept ?? "", STAGE[c.stage][0], c.offer?.ctc ?? "", c.offer?.joiningDate ?? c.joiningDate ? fD((c.offer?.joiningDate ?? c.joiningDate)!) : "", ist(c.offerReleasedAt), ist(c.respondedAt),
          `${c.docs.filter((d) => d.required && d.status === "verified").length}/${c.docs.filter((d) => d.required).length}`, c.docs.filter((d) => d.fileId).length]) };
    },
  },
  {
    key: "onboarding-tasks", name: "Onboarding tasks", category: "Onboarding Reports", range: false,
    desc: "Every onboarding task for new joiners: owner, due date and status.",
    run: async () => {
      const db = await getDb();
      const emps = await db.select({ id: t.employees.id, code: t.employees.code, name: t.employees.displayName }).from(t.employees);
      const byId = new Map(emps.map((e) => [e.id, e]));
      const rows = await onboardingTasksFor(emps.map((e) => e.id));
      return { headers: ["Employee number", "New joiner", "Task", "Type", "Owner", "Assignee", "Due", "Status", "Completed on"],
        rows: rows.map(({ task, assignee }) => [byId.get(task.employeeId)?.code ?? "", byId.get(task.employeeId)?.name ?? "", task.title, task.kind === "document" ? "Document" : "General", task.owner === "employee" ? "New joiner" : OWNER[task.owner], assignee ?? "HR team", fD(task.dueDate), TASK_STATUS[task.status], ist(task.completedAt)]) };
    },
  },
  {
    key: "attrition", name: "Attrition employee report", category: "Exit Reports", range: true,
    desc: "Everyone whose last working day falls in the selected dates: exit type, reason, tenure, rehire and settlement.",
    run: async (from, to) => {
      const rows = (await listExits(and(inArray(t.exits.status, ["in_progress", "exited"]), gte(t.exits.lastWorkingDay, from), lte(t.exits.lastWorkingDay, to)))).sort((a, b) => a.x.lastWorkingDay.localeCompare(b.x.lastWorkingDay));
      return { headers: exitCols, rows: rows.map(exitRow) };
    },
  },
  {
    key: "attrition-summary", name: "Attrition summary by month", category: "Exit Reports", range: true,
    desc: "Per month: opening headcount, joiners, exits (voluntary and involuntary), closing headcount and attrition %.",
    run: async (from, to) => {
      const db = await getDb();
      const emps = await db.select({ doj: t.employees.dateOfJoining, exit: t.employees.exitDate }).from(t.employees);
      const exits = await listExits(eq(t.exits.status, "exited"));
      const out: (string | number)[][] = [];
      for (let m = from.slice(0, 7); m <= to.slice(0, 7);) {
        const start = `${m}-01`;
        const next = new Date(`${start}T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
        const end = new Date(next.getTime() - 86400000).toISOString().slice(0, 10);
        const active = (d: string) => emps.filter((e) => (!e.doj || e.doj <= d) && (!e.exit || e.exit >= d)).length;
        const opening = active(start);
        const joined = emps.filter((e) => e.doj && e.doj >= start && e.doj <= end).length;
        const left = exits.filter((x) => x.x.lastWorkingDay >= start && x.x.lastWorkingDay <= end);
        const closing = active(end);
        const avg = (opening + closing) / 2;
        out.push([m, opening, joined, left.filter((x) => x.x.type === "resignation").length, left.filter((x) => x.x.type === "termination").length, left.length, closing, avg ? `${((left.length / avg) * 100).toFixed(1)}%` : "0%"]);
        m = next.toISOString().slice(0, 7);
      }
      return { headers: ["Month", "Opening headcount", "Joined", "Resigned", "Terminated", "Total exits", "Closing headcount", "Attrition %"], rows: out };
    },
  },
  {
    key: "exit-requests", name: "Resignations and exit requests", category: "Exit Reports", range: true,
    desc: "Every resignation or termination raised in the selected dates, including ones retained or withdrawn.",
    run: async (from, to) => {
      const rows = (await listExits(and(gte(t.exits.noticeDate, from), lte(t.exits.noticeDate, to)))).sort((a, b) => a.x.noticeDate.localeCompare(b.x.noticeDate));
      return { headers: [...exitCols, "Review note"], rows: rows.map((r) => [...exitRow(r), r.x.reviewNote ?? r.x.closeNote ?? ""]) };
    },
  },
  {
    key: "exit-tasks", name: "Exit tasks", category: "Exit Reports", range: false,
    desc: "Every exit task: employee, owner, assignee, due date and status, with overdue flagged.",
    run: async () => {
      const exits = await listExits(inArray(t.exits.status, ["in_progress", "exited"]));
      const byId = new Map(exits.map((x) => [x.x.id, x]));
      const today = todayIST();
      const rows = await tasksFor(exits.map((x) => x.x.id));
      return { headers: ["Employee number", "Employee", "Last working day", "Task", "Owner", "Assignee", "Due", "Status", "Overdue", "Completed on"],
        rows: rows.map(({ task, assignee }) => { const x = byId.get(task.exitId)!; return [x.code, x.name, fD(x.x.lastWorkingDay), task.title, OWNER[task.owner], assignee ?? "HR team", fD(task.dueDate), TASK_STATUS[task.status], task.status !== "done" && task.dueDate < today ? "Yes" : "", ist(task.completedAt)]; }) };
    },
  },
  {
    key: "exit-survey", name: "Exit survey responses", category: "Exit Reports", range: false,
    desc: "Every exit survey answer. HR only.",
    run: async () => {
      const rows = (await listExits()).filter((r) => r.x.surveyAt);
      return { headers: ["Employee number", "Employee", "Last working day", "Submitted", ...SURVEY.map((q) => q.q)], rows: rows.map((r) => [r.code, r.name, fD(r.x.lastWorkingDay), ist(r.x.surveyAt), ...SURVEY.map((q) => r.x.survey?.[q.key] ?? "")]) };
    },
  },
  {
    key: "exit-communications", name: "Exit communications log", category: "Exit Reports", range: true,
    desc: "Every message the HRMS sent to employees, managers and HR about exits, and whether it was read.",
    run: async (from, to) => {
      const db = await getDb();
      const rows = await db.select({ n: t.notifications, to: t.employees.displayName }).from(t.notifications).innerJoin(t.employees, eq(t.notifications.recipientId, t.employees.id))
        .where(and(like(t.notifications.ref, "exit:%"), gte(t.notifications.createdAt, new Date(`${from}T00:00:00+05:30`)), lte(t.notifications.createdAt, new Date(`${to}T23:59:59+05:30`)))).orderBy(desc(t.notifications.createdAt));
      const exits = new Map((await listExits()).map((x) => [`exit:${x.x.id}`, x.name]));
      return { headers: ["Sent on", "Exit of", "Sent to", "Message", "Details", "Read on"],
        rows: rows.map(({ n, to: who }) => [n.createdAt.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }), exits.get(n.ref ?? "") ?? "", who, n.title, n.body ?? "", ist(n.readAt)]) };
    },
  },
];
