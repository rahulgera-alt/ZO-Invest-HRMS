"use server";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { createSession, destroySession, devLoginEnabled } from "@/lib/auth/session";
import { getViewer } from "@/lib/auth/current";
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
