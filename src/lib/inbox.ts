import "server-only";
import { and, desc, eq, inArray, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import type { Viewer } from "@/lib/auth/current";

/** Items this viewer may act on: assigned to them, or to a role they hold (admins also cover HR). */
export function inboxScope(v: Viewer): SQL {
  const roles: ("hr" | "admin" | "employee")[] = v.role === "admin" ? ["admin", "hr"] : v.role === "hr" ? ["hr"] : [];
  return roles.length
    ? or(eq(t.inboxItems.assigneeId, v.id), inArray(t.inboxItems.assigneeRole, roles))!
    : eq(t.inboxItems.assigneeId, v.id);
}

const subj = alias(t.employees, "subj");
const closer = alias(t.employees, "closer");

export async function listInbox(v: Viewer, status: "pending" | "closed") {
  const db = await getDb();
  const statusWhere = status === "pending" ? eq(t.inboxItems.status, "pending") : inArray(t.inboxItems.status, ["done", "dismissed"]);
  return db.select({
    id: t.inboxItems.id, kind: t.inboxItems.kind, title: t.inboxItems.title, body: t.inboxItems.body,
    link: t.inboxItems.link, status: t.inboxItems.status, createdAt: t.inboxItems.createdAt, closedAt: t.inboxItems.closedAt,
    closeNote: t.inboxItems.closeNote, dedupeKey: t.inboxItems.dedupeKey, subjectId: t.inboxItems.subjectId, subjectName: subj.displayName, closedBy: closer.displayName,
  }).from(t.inboxItems)
    .leftJoin(subj, eq(t.inboxItems.subjectId, subj.id))
    .leftJoin(closer, eq(t.inboxItems.closedById, closer.id))
    .where(and(inboxScope(v), statusWhere))
    .orderBy(desc(t.inboxItems.createdAt))
    .limit(200);
}

export async function pendingCount(v: Viewer) {
  const db = await getDb();
  const rows = await db.select({ id: t.inboxItems.id }).from(t.inboxItems).where(and(inboxScope(v), eq(t.inboxItems.status, "pending")));
  return rows.length;
}

/** Close an open task automatically when the underlying data is fixed (e.g. email added). */
export async function autoClose(dedupeKey: string, byId: number, note: string) {
  const db = await getDb();
  await db.update(t.inboxItems)
    .set({ status: "done", closedAt: new Date(), closedById: byId, closeNote: note })
    .where(and(eq(t.inboxItems.dedupeKey, dedupeKey), eq(t.inboxItems.status, "pending")));
}

export function kindLabel(kind: string) {
  const [mod] = kind.split(".");
  return ({ people: "People", leave: "Leave", attendance: "Attendance", onboarding: "Onboarding", expense: "Expenses", travel: "Travel", performance: "Performance", finance: "Finance", exit: "Exits", hire: "Hiring" } as Record<string, string>)[mod] || "Task";
}
