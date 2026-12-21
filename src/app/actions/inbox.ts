"use server";
import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { inboxScope } from "@/lib/inbox";
import { audit } from "@/lib/audit";
import { refOf } from "@/lib/inbox-view";
import { hrIds, logActivity, notify } from "@/lib/notify";

const Close = z.object({
  id: z.coerce.number().int().positive(),
  status: z.enum(["done", "dismissed"]),
  note: z.string().trim().max(500).optional(),
});

export async function closeInboxItem(formData: FormData) {
  const v = await requireViewer();
  const p = Close.parse({ id: formData.get("id"), status: formData.get("status"), note: formData.get("note") || undefined });
  const db = await getDb();
  // Scope check in the WHERE clause: you can only close items you are allowed to see.
  const [row] = await db.update(t.inboxItems)
    .set({ status: p.status, closedAt: new Date(), closedById: v.id, closeNote: p.note ?? null })
    .where(and(eq(t.inboxItems.id, p.id), eq(t.inboxItems.status, "pending"), inboxScope(v)))
    .returning();
  if (!row) throw new Error("Task not found or already closed.");
  await audit({ actorId: v.id, actorLabel: v.name }, p.status === "done" ? "TASK_DONE" : "TASK_DISMISSED", "inbox", row.id, row.title);
  revalidatePath("/", "layout");
}

/** Comment on a request from the Inbox: kept in its activity log, and the requester is told. */
export async function commentOnInbox(id: number, note: string): Promise<{ ok?: string; error?: string }> {
  const v = await requireViewer();
  const text = String(note ?? "").trim();
  if (text.length < 2) return { error: "Write a comment first." };
  if (text.length > 1000) return { error: "Keep the comment under 1000 characters." };
  const db = await getDb();
  const [it] = await db.select().from(t.inboxItems).where(and(eq(t.inboxItems.id, Number(id)), inboxScope(v)));
  if (!it) return { error: "Task not found." };
  const ref = await refOf(it);
  await logActivity(ref, { id: v.id, name: v.name }, "Commented", text);
  // Exit reviews: comments stay between the reviewers (manager and HR); elsewhere the requester is told.
  if (ref.startsWith("exit:")) {
    const [e] = it.subjectId ? await db.select({ m: t.employees.managerId }).from(t.employees).where(eq(t.employees.id, it.subjectId)) : [];
    await notify([e?.m, ...(await hrIds())].filter((x) => x !== it.subjectId), { title: `${v.name} commented on ${it.title}`, body: text, link: `/org/exits/${ref.slice(5)}`, ref }, { id: v.id, name: v.name });
    revalidatePath("/", "layout");
    return { ok: "Comment added. Only the reviewers see it." };
  }
  await notify([it.subjectId], { title: `${v.name} commented on ${it.title}`, body: text, link: ref.startsWith("exit:") ? `/people/${it.subjectId}?tab=exit` : ref.startsWith("leave:") ? "/me/leave" : "/me/attendance", ref }, { id: v.id, name: v.name });
  revalidatePath("/", "layout");
  return { ok: "Comment added." };
}

export async function markNotificationsRead(): Promise<void> {
  const v = await requireViewer();
  const db = await getDb();
  await db.update(t.notifications).set({ readAt: new Date() }).where(and(eq(t.notifications.recipientId, v.id), isNull(t.notifications.readAt)));
  revalidatePath("/", "layout");
}
