import "server-only";
import { and, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { getDb, t } from "@/db";

type Actor = { id: number | null; name: string };

/** Who is in HR (role hr or admin), for messages meant for "HR". */
export async function hrIds() {
  const db = await getDb();
  return (await db.select({ id: t.employees.id }).from(t.employees).where(and(inArray(t.employees.role, ["hr", "admin"]), ne(t.employees.status, "exited")))).map((x) => x.id);
}

/**
 * In-app message to each person (duplicates removed, the actor left out unless `includeActor`).
 * This is the communication log too: every message for a record carries its `ref`.
 */
export async function notify(recipients: (number | null | undefined)[], msg: { title: string; body?: string | null; link?: string | null; ref?: string | null }, actor?: Actor, includeActor = false) {
  const ids = [...new Set(recipients.filter((x): x is number => typeof x === "number"))].filter((x) => includeActor || x !== actor?.id);
  if (!ids.length) return;
  const db = await getDb();
  await db.insert(t.notifications).values(ids.map((recipientId) => ({ recipientId, title: msg.title, body: msg.body ?? null, link: msg.link ?? null, ref: msg.ref ?? null })));
}

/** One line in a request's activity log. */
export async function logActivity(ref: string, actor: Actor | null, action: string, note?: string | null) {
  const db = await getDb();
  await db.insert(t.activity).values({ ref, actorId: actor?.id ?? null, actorLabel: actor?.name ?? "System", action, note: note ?? null });
}

export async function activityFor(refs: string[]) {
  if (!refs.length) return [];
  const db = await getDb();
  return db.select().from(t.activity).where(inArray(t.activity.ref, refs)).orderBy(t.activity.at);
}

export async function myNotifications(employeeId: number, limit = 100) {
  const db = await getDb();
  return db.select().from(t.notifications).where(eq(t.notifications.recipientId, employeeId)).orderBy(desc(t.notifications.createdAt)).limit(limit);
}

export async function unreadCount(employeeId: number) {
  const db = await getDb();
  return (await db.select({ id: t.notifications.id }).from(t.notifications).where(and(eq(t.notifications.recipientId, employeeId), isNull(t.notifications.readAt)))).length;
}

/** Messages sent about one record (the communication log on an exit). */
export async function messagesFor(ref: string) {
  const db = await getDb();
  return db.select({ n: t.notifications, to: t.employees.displayName }).from(t.notifications)
    .innerJoin(t.employees, eq(t.notifications.recipientId, t.employees.id))
    .where(or(eq(t.notifications.ref, ref))).orderBy(desc(t.notifications.createdAt));
}
