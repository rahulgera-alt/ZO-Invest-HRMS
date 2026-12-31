import "server-only";
import { backendJson } from "@/lib/backend";
import { empMap, getCoreState, getInboxState } from "@/lib/api-store";
import type { Viewer } from "@/lib/auth/current";

function inScope(v: Viewer, it: { assigneeId: string | null; assigneeRole: string | null }) {
  const roles = v.role === "admin" ? ["admin", "hr"] : v.role === "hr" ? ["hr"] : [];
  return it.assigneeId === v.id || (it.assigneeRole != null && roles.includes(it.assigneeRole));
}

export async function listInbox(v: Viewer, status: "pending" | "closed") {
  const [{ inboxItems }, { employees }] = await Promise.all([getInboxState(), getCoreState()]);
  const em = empMap(employees);
  return inboxItems
    .filter((it) => inScope(v, it) && (status === "pending" ? it.status === "pending" : it.status !== "pending"))
    .slice(0, 200)
    .map((it) => ({
      id: it.id, kind: it.kind, title: it.title, body: it.body, link: it.link, status: it.status,
      createdAt: it.createdAt, closedAt: it.closedAt, closeNote: it.closeNote, dedupeKey: it.dedupeKey,
      subjectId: it.subjectId,
      subjectName: it.subjectId ? em.get(it.subjectId)?.displayName ?? null : null,
      closedBy: it.closedById ? em.get(it.closedById)?.displayName ?? it.closedById : null,
    }));
}

export async function pendingCount(v: Viewer) {
  const { inboxItems } = await getInboxState();
  return inboxItems.filter((it) => inScope(v, it) && it.status === "pending").length;
}

export async function autoClose(dedupeKey: string, _byId: string, note: string) {
  await backendJson("POST", "/api/hrms/inbox/close-key", { dedupeKey, status: "done", note });
}

export function kindLabel(kind: string) {
  const [mod] = kind.split(".");
  return ({ people: "People", leave: "Leave", attendance: "Attendance", onboarding: "Onboarding", expense: "Expenses", travel: "Travel", performance: "Performance", finance: "Finance", exit: "Exits", hire: "Hiring" } as Record<string, string>)[mod] || "Task";
}
