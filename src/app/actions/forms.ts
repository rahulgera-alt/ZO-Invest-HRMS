"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { requireViewer, requirePeopleAdmin } from "@/lib/auth/current";
import { isPreviewing } from "@/lib/target";
import { saveUpload } from "@/lib/files";
import { autoClose } from "@/lib/inbox";
import { audit } from "@/lib/audit";
import type { FormState } from "@/app/actions/people";
import { FEEDBACK_TO, FEEDBACK_CATEGORIES } from "@/lib/form-constants";

const Feedback = z.object({ to: z.enum(FEEDBACK_TO, { message: "Choose who should receive this." }), category: z.enum(FEEDBACK_CATEGORIES, { message: "Choose a category." }), message: z.string().trim().min(10, "Please write at least a sentence.").max(4000), share: z.literal("on").optional() });

export async function submitFeedback(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requireViewer();
  if (await isPreviewing(v)) return { error: "You're previewing someone else. Switch back to My dashboard to submit." };
  const values = { to: String(fd.get("to") ?? ""), category: String(fd.get("category") ?? ""), message: String(fd.get("message") ?? ""), share: String(fd.get("share") ?? "") };
  const p = Feedback.safeParse({ to: fd.get("to"), category: fd.get("category"), message: fd.get("message"), share: fd.get("share") || undefined });
  if (!p.success) return { fieldErrors: p.error.flatten().fieldErrors, values };
  await backendJson("POST", "/api/hrms/forms/feedback", { anonymous: !p.data.share, data: { to: p.data.to, category: p.data.category, message: p.data.message } });
  revalidatePath("/admin/forms");
  return { ok: p.data.share ? "Thank you. Your feedback has been shared with your name." : "Thank you. Your feedback has been shared anonymously." };
}

const Finance = z.object({ employeeCode: z.string().trim().max(40), query: z.string().trim().min(5, "Please describe your query.").max(4000) });

export async function submitFinanceQuery(_: FormState, fd: FormData): Promise<FormState> {
  const v = await requireViewer();
  if (await isPreviewing(v)) return { error: "You're previewing someone else. Switch back to My dashboard to submit." };
  const values = { employeeCode: String(fd.get("employeeCode") ?? ""), query: String(fd.get("query") ?? "") };
  const p = Finance.safeParse(values);
  if (!p.success) return { fieldErrors: p.error.flatten().fieldErrors, values };
  const file = await saveUpload(fd.get("file"), v.id);
  if (file && typeof file === "object") return { fieldErrors: { file: [file.error] }, values };
  const row = await backendJson<{ externalId: string }>("POST", "/api/hrms/forms/finance", { anonymous: false, data: { employeeCode: p.data.employeeCode || v.code, query: p.data.query }, fileId: file });
  await backendJson("POST", "/api/hrms/inbox", { kind: "finance.query", title: `Finance query from ${v.name}`, body: p.data.query.slice(0, 300), assigneeRole: "admin", subjectId: v.id, link: `/admin/forms?tab=finance#r-${row.externalId}`, dedupeKey: `form:${row.externalId}` });
  await audit({ actorId: v.id, actorLabel: v.name }, "FINANCE_QUERY", "form_responses", row.externalId, p.data.query.slice(0, 80));
  revalidatePath("/", "layout");
  return { ok: "Your query has been sent to the Finance helpdesk. You'll hear back on your work email." };
}

export async function resolveResponse(fd: FormData) {
  const v = await requirePeopleAdmin();
  const id = String(fd.get("id") ?? "").trim(), reply = String(fd.get("reply") ?? "").trim() || undefined;
  await backendJson("PATCH", `/api/hrms/forms/${encodeURIComponent(id)}`, { status: "resolved", reply });
  await autoClose(`form:${id}`, v.id, reply || "Resolved");
  await audit({ actorId: v.id, actorLabel: v.name }, "FORM_RESOLVED", "form_responses", id, "resolved");
  revalidatePath("/", "layout");
}
