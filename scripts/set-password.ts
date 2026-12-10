/**
 * Set someone's sign-in password from this PC (used once, for the first admin; after that HR sets
 * passwords on each profile). The password is typed at a hidden prompt and only its hash is stored.
 *
 *   npm.cmd run set-password -- you@example.com            local database (.data/pglite)
 *   npm.cmd run set-password -- you@example.com --prod     live database (reads .env.neon)
 *   add --admin to make the typed email the (only) admin's sign-in email
 */
import { config } from "dotenv";
import { createInterface } from "node:readline";
import { eq, sql } from "drizzle-orm";

const args = process.argv.slice(2);
const prod = args.includes("--prod");
const attachAdmin = args.includes("--admin");
let email = (args.find((a) => !a.startsWith("--")) || "").trim().toLowerCase();
config({ path: prod ? ".env.neon" : ".env.local", override: true, quiet: true });
if (!prod) delete process.env.DATABASE_URL; // local runs never touch the live database

function askHidden(q: string): Promise<string> {
  return new Promise((res) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let shown = false;
    out._writeToOutput = (s: string) => { if (!shown) { out.output.write(s); shown = true; } else if (s.includes("\n")) out.output.write("\n"); else out.output.write("*"); };
    rl.question(q, (a) => { rl.close(); res(a); });
  });
}

function ask(q: string): Promise<string> {
  return new Promise((res) => { const rl = createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); res(a.trim().toLowerCase()); }); });
}

async function main() {
  if (!email) email = await ask("Sign-in email: ");
  if (!email.includes("@")) throw new Error("Give the sign-in email: npm.cmd run set-password -- you@example.com [--prod] [--admin]");
  if (prod && !process.env.DATABASE_URL) throw new Error(".env.neon with DATABASE_URL is missing.");
  const { openDb } = await import("../src/db/open");
  const t = await import("../src/db/schema");
  const { hashPassword, passwordOk, PASSWORD_RULE } = await import("../src/lib/auth/password");
  const db = await openDb();
  console.log(`Database: ${prod ? "LIVE (Neon)" : "local"}`);

  let [emp] = await db.select().from(t.employees).where(sql`lower(${t.employees.email}) = ${email}`);
  if (!emp && attachAdmin) {
    // Use the typed email as the admin's sign-in email (only when there is exactly one admin).
    const admins = await db.select({ id: t.employees.id }).from(t.employees).where(eq(t.employees.role, "admin"));
    if (admins.length !== 1) throw new Error(`Found ${admins.length} admins; set the email on the right profile first.`);
    [emp] = await db.update(t.employees).set({ email, updatedAt: new Date() }).where(eq(t.employees.id, admins[0].id)).returning();
    console.log(`Sign-in email for ${emp.displayName} is now ${email}.`);
  }
  if (!emp) throw new Error(`No employee has the email ${email}. Add it to their profile first${attachAdmin ? "" : ", or use --admin for the first admin"}.`);

  const pw = await askHidden(`New password for ${emp.displayName}: `);
  if (!passwordOk(pw)) throw new Error(PASSWORD_RULE);
  if ((await askHidden("Type it again: ")) !== pw) throw new Error("The passwords don't match.");
  const passwordHash = await hashPassword(pw);
  await db.insert(t.credentials).values({ employeeId: emp.id, passwordHash })
    .onConflictDoUpdate({ target: t.credentials.employeeId, set: { passwordHash, failedCount: 0, lockedUntil: null, updatedAt: new Date() } });
  await db.insert(t.auditLog).values({ actorLabel: "set-password script", action: "PASSWORD_SET", entity: "employee", entityId: String(emp.id), summary: `Set the sign-in password for ${emp.displayName}` });
  console.log(`Done. ${emp.displayName} can sign in with ${email}.`);
  process.exit(0);
}

main().catch((e) => { console.error(`\n${e instanceof Error ? e.message : e}`); process.exit(1); });
