"use server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requireViewer, requirePeopleAdmin } from "@/lib/auth/current";
import { isPreviewing } from "@/lib/target";
import { saveUpload } from "@/lib/files";
import { autoClose } from "@/lib/inbox";
import { audit } from "@/lib/audit";
import type { FormState } from "@/app/actions/people";
import { FEEDBACK_TO, FEEDBACK_CATEGORIES } from "@/lib/form-constants";


const Feedback = z.object({
  to: z.enum(FEEDBACK_TO, { message: "Choose who should receive this." }),
  category: z.enum(FEEDBACK_CATEGORIES, { message: "Choose a category." }),
  message: z.string().trim().min(10, "Please write at least a sentence.").max(4000),
  share: z.literal("on").optional(),
});

/** Feedback Box. Unless the sender ticks "include my name", no employee id is stored: it is anonymous in the database too. */
export async function submitFeedback(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requireViewer();
  if (await isPreviewing(v)) return { error: "You're previewing someone else. Switch back to My dashboard to submit." };
  const p = Feedback.safeParse({ to: fd.get("to"), category: fd.get("category"), message: fd.get("message"), share: fd.get("share") || undefined });
  const values = { to: String(fd.get("to") ?? ""), category: String(fd.get("category") ?? ""), message: String(fd.get("message") ?? ""), share: String(fd.get("share") ?? "") };
  if (!p.success) return { fieldErrors: p.error.flatten().fieldErrors, values };
  const db = await getDb();
  await db.insert(t.formResponses).values({ form: "feedback", employeeId: p.data.share ? v.id : null, data: { to: p.data.to, category: p.data.category, message: p.data.message } });
  revalidatePath("/admin/forms");
  return { ok: p.data.share ? "Thank you. Your feedback has been shared with your name." : "Thank you. Your feedback has been shared anonymously." };
}

const Finance = z.object({
  employeeCode: z.string().trim().max(40),
  query: z.string().trim().min(5, "Please describe your query.").max(4000),
});

/** Finance Helpdesk: stored with the sender, raises an Inbox task for HR/admin. */
export async function submitFinanceQuery(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requireViewer();
  if (await isPreviewing(v)) return { error: "You're previewing someone else. Switch back to My dashboard to submit." };
  const values = { employeeCode: String(fd.get("employeeCode") ?? ""), query: String(fd.get("query") ?? "") };
  const p = Finance.safeParse(values);
  if (!p.success) return { fieldErrors: p.error.flatten().fieldErrors, values };
  const file = await saveUpload(fd.get("file"), v.id);
  if (file && typeof file === "object") return { fieldErrors: { file: [file.error] }, values };
  const db = await getDb();
  const [row] = await db.insert(t.formResponses).values({ form: "finance", employeeId: v.id, data: { employeeCode: p.data.employeeCode || v.code, query: p.data.query }, fileId: file }).returning({ id: t.formResponses.id });
  await db.insert(t.inboxItems).values({
    kind: "finance.query", title: `Finance query from ${v.name}`, body: p.data.query.slice(0, 300),
    assigneeRole: "admin", subjectId: v.id, link: `/admin/forms?tab=finance#r-${row.id}`, dedupeKey: `form:${row.id}`,
  });
  await audit({ actorId: v.id, actorLabel: v.name }, "FINANCE_QUERY", "form_responses", row.id, p.data.query.slice(0, 80));
  revalidatePath("/", "layout");
  return { ok: "Your query has been sent to the Finance helpdesk. You'll hear back on your work email." };
}

const Resolve = z.object({ id: z.coerce.number().int().positive(), reply: z.string().trim().max(2000).optional() });

/** HR/admin marks a feedback or finance query as handled (closes its Inbox task). */
export async function resolveResponse(fd: FormData) {
  const v = await requirePeopleAdmin();
  const p = Resolve.parse({ id: fd.get("id"), reply: fd.get("reply") || undefined });
  const db = await getDb();
  const [row] = await db.update(t.formResponses).set({ status: "resolved", reply: p.reply ?? null, resolvedById: v.id, resolvedAt: new Date() })
    .where(and(eq(t.formResponses.id, p.id), eq(t.formResponses.status, "new"))).returning({ id: t.formResponses.id, form: t.formResponses.form });
  if (!row) return;
  await autoClose(`form:${row.id}`, v.id, p.reply || "Resolved");
  await audit({ actorId: v.id, actorLabel: v.name }, "FORM_RESOLVED", "form_responses", row.id, row.form);
  revalidatePath("/", "layout");
}
