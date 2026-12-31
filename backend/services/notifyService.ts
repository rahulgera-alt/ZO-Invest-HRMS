import { Employee } from "../models/Employee";
import { Activity, InboxItem, Notification } from "../models/Inbox";

export async function hrEmployeeIds(): Promise<string[]> {
  const rows = await Employee.find({ role: { $in: ["hr", "admin"] }, employmentStatus: 0 }).select({ kekaEmployeeId: 1 }).lean();
  return rows.map((r) => r.kekaEmployeeId);
}

export async function notifyUsers(
  recipients: Array<string | undefined | null>,
  msg: { title: string; body?: string; link?: string; ref?: string },
  excludeId?: string
): Promise<void> {
  const ids = [...new Set(recipients.filter((x): x is string => Boolean(x)))].filter((id) => id !== excludeId);
  if (!ids.length) return;
  await Notification.insertMany(
    ids.map((recipientId) => ({
      recipientId,
      title: msg.title,
      body: msg.body,
      link: msg.link,
      ref: msg.ref,
    }))
  );
}

export async function logActivity(ref: string, actorLabel: string, action: string, actorId?: string, note?: string): Promise<void> {
  await Activity.create({ ref, actorId, actorLabel, action, note });
}

export async function upsertInboxItem(params: {
  kind: string;
  title: string;
  body?: string;
  assigneeId?: string;
  assigneeRole?: "employee" | "hr" | "admin";
  subjectId?: string;
  link?: string;
  dedupeKey?: string;
}): Promise<void> {
  if (params.dedupeKey) {
    await InboxItem.findOneAndUpdate(
      { dedupeKey: params.dedupeKey },
      { $setOnInsert: { ...params, status: "pending" } },
      { upsert: true }
    );
    return;
  }
  await InboxItem.create({ ...params, status: "pending" });
}

export async function closeInboxByDedupe(dedupeKey: string, closedBy?: string, closeNote?: string): Promise<void> {
  await InboxItem.updateMany(
    { dedupeKey, status: "pending" },
    { $set: { status: "done", closedAt: new Date(), closedBy, closeNote } }
  );
}
