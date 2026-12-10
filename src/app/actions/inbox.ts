"use server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { inboxScope } from "@/lib/inbox";
import { audit } from "@/lib/audit";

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
