/**
 * One-time (re-runnable) import of the employee master from the Apps Script HRMS Google Sheet.
 *
 *   npm run import:sheet
 *
 * Reads data/sheet-snapshot.json (names, DOJ, manager from HRMS_Employees + Leave Tracker).
 * The admin's work email comes from ADMIN_EMAILS in .env.local, never from code.
 * Safe to run again: employees are matched by their sheet name and updated, not duplicated.
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();
import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { openDb } from "../src/db/open";
import * as t from "../src/db/schema";

type SnapEmp = { name: string; doj: string; managerName: string; designation: string; status: string };
type Snapshot = {
  source: string;
  defaults: { department: string; location: string };
  admin: { name: string; department: string; designation: string };
  employees: SnapEmp[];
};

const MONTHS: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
function parseDoj(s: string): string | null {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(s.trim());
  return m ? `${m[3]}-${MONTHS[m[2]]}-${m[1].padStart(2, "0")}` : null;
}
function splitName(n: string) {
  const parts = n.trim().split(/\s+/);
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

async function main() {
  const snap = JSON.parse(readFileSync("data/sheet-snapshot.json", "utf8")) as Snapshot;
  const adminEmail = (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)[0] || null;
  const db = await openDb();

  const dept = async (name: string) => {
    const found = await db.select().from(t.departments).where(eq(t.departments.name, name));
    if (found[0]) return found[0].id;
    const [row] = await db.insert(t.departments).values({ name }).returning();
    return row.id;
  };
  const loc = async (name: string) => {
    const found = await db.select().from(t.locations).where(eq(t.locations.name, name));
    if (found[0]) return found[0].id;
    const [row] = await db.insert(t.locations).values({ name, city: name }).returning();
    return row.id;
  };
  const nextCode = async () => {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(t.employees);
    return `ZOI-${String(Number(n) + 1).padStart(4, "0")}`;
  };
  const bySheetName = async (name: string) => {
    const rows = await db.select().from(t.employees).where(sql`${t.employees.meta}->>'sheetName' = ${name}`);
    return rows[0];
  };

  const locationId = await loc(snap.defaults.location);

  // 1. Admin / manager
  let admin = await bySheetName(snap.admin.name);
  const adminFields = {
    ...splitName(snap.admin.name),
    displayName: snap.admin.name,
    designation: snap.admin.designation,
    departmentId: await dept(snap.admin.department),
    locationId,
    role: "admin" as const,
    status: "active" as const,
  };
  if (admin) {
    [admin] = await db.update(t.employees).set({ ...adminFields, email: admin.email ?? adminEmail, updatedAt: new Date() }).where(eq(t.employees.id, admin.id)).returning();
  } else {
    [admin] = await db.insert(t.employees).values({ ...adminFields, code: await nextCode(), email: adminEmail, meta: { sheetName: snap.admin.name, source: "sheet" } }).returning();
  }

  // 2. Employees
  const teamDept = await dept(snap.defaults.department);
  const imported: t.Employee[] = [];
  for (const e of snap.employees) {
    const fields = {
      ...splitName(e.name),
      displayName: e.name,
      designation: e.designation || null,
      departmentId: teamDept,
      locationId,
      managerId: e.managerName === snap.admin.name ? admin.id : null,
      dateOfJoining: parseDoj(e.doj),
      status: (e.status === "Inactive" ? "exited" : "active") as "exited" | "active",
    };
    const existing = await bySheetName(e.name);
    const [row] = existing
      ? await db.update(t.employees).set({ ...fields, updatedAt: new Date() }).where(eq(t.employees.id, existing.id)).returning()
      : await db.insert(t.employees).values({ ...fields, code: await nextCode(), meta: { sheetName: e.name, source: "sheet" } }).returning();
    imported.push(row);
  }

  // 3. Inbox: HR has to add a sign-in email (and set a password) before anyone can sign in.
  for (const e of [admin, ...imported]) {
    if (e.email) continue;
    await db.insert(t.inboxItems).values({
      kind: "people.missing_email",
      title: `Add sign-in email for ${e.displayName}`,
      body: "They can't sign in until their sign-in email is on their profile and HR sets a password.",
      assigneeRole: "admin",
      subjectId: e.id,
      link: `/people/${e.id}?edit=1`,
      dedupeKey: `missing_email:${e.id}`,
    }).onConflictDoNothing();
  }

  await db.insert(t.auditLog).values({
    actorLabel: "Sheet import",
    action: "IMPORT",
    entity: "employee",
    summary: `Imported ${imported.length + 1} employees from ${snap.source}`,
  });

  console.log(`Imported/updated ${imported.length + 1} employees.${adminEmail ? "" : " ADMIN_EMAILS is empty: the admin has no sign-in email yet."}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
