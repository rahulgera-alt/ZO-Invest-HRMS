"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { getCoreState, getInboxState } from "@/lib/api-store";
import { requireViewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { refOf } from "@/lib/inbox-view";
import { hrIds, logActivity, notify } from "@/lib/notify";

const Close = z.object({ id: z.string().min(1), status: z.enum(["done", "dismissed"]), note: z.string().trim().max(500).optional() });

export async function closeInboxItem(formData: FormData) {
  const v = await requireViewer();
  const p = Close.parse({ id: formData.get("id"), status: formData.get("status"), note: formData.get("note") || undefined });
  await backendJson("PATCH", `/api/hrms/inbox/${encodeURIComponent(p.id)}`, { status: p.status, note: p.note });
  await audit({ actorId: v.id, actorLabel: v.name }, p.status === "done" ? "TASK_DONE" : "TASK_DISMISSED", "inbox", p.id, `Inbox ${p.id}`);
  revalidatePath("/", "layout");
}

export async function commentOnInbox(id: string, note: string): Promise<{ ok?: string; error?: string }> {
  const v = await requireViewer();
  const text = String(note ?? "").trim();
  if (text.length < 2) return { error: "Write a comment first." };
  const { inboxItems } = await getInboxState();
  const it = inboxItems.find((x) => x.id === id);
  if (!it) return { error: "Task not found." };
  const ref = await refOf(it);
  await logActivity(ref, { id: v.id, name: v.name }, "Commented", text);
  if (ref.startsWith("exit:")) {
    const { employees } = await getCoreState();
    const mgr = it.subjectId ? employees.find((e) => e.id === it.subjectId)?.managerId : undefined;
    await notify([mgr, ...(await hrIds())].filter((x) => x !== it.subjectId), { title: `${v.name} commented on ${it.title}`, body: text, link: `/org/exits/${ref.slice(5)}`, ref }, { id: v.id, name: v.name });
    revalidatePath("/", "layout");
    return { ok: "Comment added. Only the reviewers see it." };
  }
  await notify([it.subjectId], { title: `${v.name} commented on ${it.title}`, body: text, link: ref.startsWith("leave:") ? "/me/leave" : "/me/attendance", ref }, { id: v.id, name: v.name });
  revalidatePath("/", "layout");
  return { ok: "Comment added." };
}

export async function markNotificationsRead(): Promise<void> {
  await requireViewer();
  await backendJson("POST", "/api/hrms/notifications/read");
  revalidatePath("/", "layout");
}
