import "server-only";
import { backendJson } from "@/lib/backend";
import { empMap, getCoreState, getInboxState } from "@/lib/api-store";

type Actor = { id: string | null; name: string };

export async function hrIds() {
  const { employees } = await getCoreState();
  return employees.filter((e) => (e.role === "hr" || e.role === "admin") && e.status !== "exited").map((e) => e.id);
}

export async function notify(recipients: (string | null | undefined)[], msg: { title: string; body?: string | null; link?: string | null; ref?: string | null }, actor?: Actor, includeActor = false) {
  const ids = [...new Set(recipients.filter((x): x is string => Boolean(x)))].filter((x) => includeActor || x !== actor?.id);
  if (!ids.length) return;
  await backendJson("POST", "/api/hrms/notifications", { recipients: ids, ...msg });
}

export async function logActivity(ref: string, actor: Actor | null, action: string, note?: string | null) {
  await backendJson("POST", "/api/hrms/activity", { ref, actorId: actor?.id ?? null, actorLabel: actor?.name ?? "System", action, note: note ?? null });
}

export async function activityFor(refs: string[]) {
  if (!refs.length) return [];
  const { activity } = await getInboxState();
  return activity.filter((a) => refs.includes(a.ref));
}

export async function myNotifications(employeeId: string, limit = 100) {
  const { notifications } = await getInboxState();
  return notifications.filter((n) => n.recipientId === employeeId).slice(0, limit);
}

export async function unreadCount(employeeId: string) {
  const { notifications } = await getInboxState();
  return notifications.filter((n) => n.recipientId === employeeId && !n.readAt).length;
}

export async function messagesFor(ref: string) {
  const [{ notifications }, { employees }] = await Promise.all([getInboxState(), getCoreState()]);
  const em = empMap(employees);
  return notifications
    .filter((n) => n.ref === ref)
    .map((n) => ({ n, to: em.get(n.recipientId)?.displayName ?? "Former employee" }));
}
