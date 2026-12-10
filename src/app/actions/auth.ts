"use server";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import { createSession, destroySession, devLoginEnabled } from "@/lib/auth/session";
import { getViewer, requireViewer } from "@/lib/auth/current";
import { DUMMY_HASH, hashPassword, passwordOk, PASSWORD_RULE, verifyPassword } from "@/lib/auth/password";
import { audit } from "@/lib/audit";

export async function devSignIn(formData: FormData) {
  if (!devLoginEnabled()) throw new Error("Dev sign-in is disabled.");
  const eid = Number(formData.get("eid"));
  const db = await getDb();
  const [emp] = await db.select().from(t.employees).where(eq(t.employees.id, eid));
  if (!emp || emp.status === "exited") redirect("/login?error=not_registered");
  await createSession({ eid: emp.id, via: "dev" });
  await audit({ actorId: emp.id, actorLabel: emp.displayName }, "LOGIN", "session", emp.id, "Signed in (local dev)");
  redirect("/");
}

export async function signOut() {
  const v = await getViewer();
  await destroySession();
  if (v) await audit({ actorId: v.id, actorLabel: v.name }, "LOGOUT", "session", v.id, "Signed out");
  redirect("/login");
}

export type PwState = { error?: string; ok?: string } | undefined;

const MAX_FAILS = 5, LOCK_MIN = 15;
const WRONG = "Email or password is incorrect.";

/** Email + password sign-in. 5 wrong passwords lock the account for 15 minutes. */
export async function passwordSignIn(_: PwState, fd: FormData): Promise<PwState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };
  const db = await getDb();
  const [emp] = await db.select().from(t.employees).where(sql`lower(${t.employees.email}) = ${email}`);
  const [cred] = emp ? await db.select().from(t.credentials).where(eq(t.credentials.employeeId, emp.id)) : [];
  if (!emp || !cred) { await verifyPassword(password, DUMMY_HASH); return { error: WRONG }; }
  if (cred.lockedUntil && cred.lockedUntil > new Date()) {
    const mins = Math.ceil((cred.lockedUntil.getTime() - Date.now()) / 60000);
    return { error: `Too many wrong attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}, or ask HR to reset your password.` };
  }
  if (!(await verifyPassword(password, cred.passwordHash))) {
    const fails = cred.failedCount + 1;
    const lock = fails >= MAX_FAILS;
    await db.update(t.credentials).set({ failedCount: lock ? 0 : fails, lockedUntil: lock ? new Date(Date.now() + LOCK_MIN * 60000) : null })
      .where(eq(t.credentials.employeeId, emp.id));
    if (lock) await audit({ actorId: emp.id, actorLabel: emp.displayName }, "LOCKED", "session", emp.id, `Locked for ${LOCK_MIN} min after ${MAX_FAILS} wrong passwords`);
    return { error: lock ? `Too many wrong attempts. This account is locked for ${LOCK_MIN} minutes.` : WRONG };
  }
  if (emp.status === "exited") return { error: "Your HRMS access has ended." };
  await db.update(t.credentials).set({ failedCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(t.credentials.employeeId, emp.id));
  await createSession({ eid: emp.id, via: "password" });
  await audit({ actorId: emp.id, actorLabel: emp.displayName }, "LOGIN", "session", emp.id, "Signed in with password");
  redirect("/");
}

/** HR/admin sets (or resets) someone's password. Also clears a lockout. */
export async function setPasswordFor(_: PwState, fd: FormData): Promise<PwState> {
  const v = await requireViewer();
  if (!v.isPeopleAdmin) return { error: "Only HR or admins can set passwords." };
  const id = Number(fd.get("id"));
  const pw = String(fd.get("password") ?? "");
  if (!passwordOk(pw)) return { error: PASSWORD_RULE };
  const db = await getDb();
  const [emp] = await db.select({ id: t.employees.id, name: t.employees.displayName, email: t.employees.email }).from(t.employees).where(eq(t.employees.id, id));
  if (!emp) return { error: "Employee not found." };
  if (!emp.email) return { error: "Add a sign-in email to this profile first (Edit → Sign-in email)." };
  const passwordHash = await hashPassword(pw);
  await db.insert(t.credentials).values({ employeeId: id, passwordHash, setById: v.id })
    .onConflictDoUpdate({ target: t.credentials.employeeId, set: { passwordHash, setById: v.id, failedCount: 0, lockedUntil: null, updatedAt: new Date() } });
  await audit({ actorId: v.id, actorLabel: v.name }, "PASSWORD_SET", "employee", id, `Set the sign-in password for ${emp.name}`);
  return { ok: `Password set. ${emp.name.split(" ")[0]} can now sign in with ${emp.email}.` };
}

/** Anyone changes their own password (current one required). */
export async function changeOwnPassword(_: PwState, fd: FormData): Promise<PwState> {
  const v = await requireViewer();
  const cur = String(fd.get("current") ?? ""), next = String(fd.get("password") ?? ""), again = String(fd.get("again") ?? "");
  if (!passwordOk(next)) return { error: PASSWORD_RULE };
  if (next !== again) return { error: "The new passwords don't match." };
  const db = await getDb();
  const [cred] = await db.select().from(t.credentials).where(eq(t.credentials.employeeId, v.id));
  if (!cred || !(await verifyPassword(cur, cred.passwordHash))) return { error: "Your current password is incorrect." };
  await db.update(t.credentials).set({ passwordHash: await hashPassword(next), setById: v.id, updatedAt: new Date() }).where(eq(t.credentials.employeeId, v.id));
  await audit({ actorId: v.id, actorLabel: v.name }, "PASSWORD_CHANGE", "employee", v.id, "Changed own password");
  return { ok: "Password changed." };
}
