"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { getContentState } from "@/lib/api-store";
import { requirePeopleAdmin, requireViewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { saveUpload } from "@/lib/files";

export type CState = { ok?: string; error?: string } | undefined;

const Link = z.object({ title: z.string().trim().min(2, "Give the link a title").max(60), kind: z.enum(["link", "form", "file"]), url: z.string().trim().max(1000).optional() });
function safeUrl(u: string) {
  if (u.startsWith("/") && !u.startsWith("//")) return u;
  try { const x = new URL(u); return ["http:", "https:", "mailto:"].includes(x.protocol) ? x.toString() : null; } catch { return null; }
}

export async function saveQuickLink(_: CState, fd: FormData): Promise<CState> {
  const v = await requirePeopleAdmin();
  const p = Link.safeParse({ title: fd.get("title"), kind: fd.get("kind"), url: fd.get("url") || undefined });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const a = p.data;
  const id = String(fd.get("id") ?? "").trim();
  let url: string | null = null, fileId: string | null = null;
  if (a.kind === "file") {
    const up = await saveUpload(fd.get("file"), v.id);
    if (up && typeof up === "object") return up;
    fileId = up;
    if (!fileId && !id) return { error: "Choose a document to upload." };
  } else {
    url = a.url ? safeUrl(a.url) : null;
    if (!url) return { error: a.kind === "form" ? "Paste the Google Form link." : "Enter a valid URL." };
  }
  const { quickLinks } = await getContentState();
  if (id) {
    await backendJson("PATCH", `/api/hrms/content/quick-links/${encodeURIComponent(id)}`, {
      title: a.title, kind: a.kind, url, ...(fileId ? { fileId } : {}),
    });
  } else {
    await backendJson("POST", "/api/hrms/content/quick-links", {
      title: a.title, kind: a.kind, url, fileId, sort: Math.max(0, ...quickLinks.map((x) => x.sort)) + 1,
    });
  }
  await audit({ actorId: v.id, actorLabel: v.name }, id ? "QUICKLINK_UPDATED" : "QUICKLINK_ADDED", "quick_link", id || null, `${a.title} (${a.kind})`);
  revalidatePath("/", "layout");
  return { ok: id ? "Quick link updated" : "Quick link added" };
}

export async function quickLinkOp(fd: FormData) {
  const v = await requirePeopleAdmin();
  const id = String(fd.get("id") ?? "").trim(), op = String(fd.get("op"));
  const { quickLinks } = await getContentState();
  const all = [...quickLinks].sort((a, b) => a.sort - b.sort);
  const i = all.findIndex((x) => x.id === id);
  if (i < 0) return;
  if (op === "delete") {
    await backendJson("PATCH", `/api/hrms/content/quick-links/${encodeURIComponent(id)}`, { active: false });
    await audit({ actorId: v.id, actorLabel: v.name }, "QUICKLINK_DELETED", "quick_link", id, all[i].title);
  } else if (op === "toggle") {
    await backendJson("PATCH", `/api/hrms/content/quick-links/${encodeURIComponent(id)}`, { active: !all[i].active });
  } else if (op === "up" || op === "down") {
    const j = op === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= all.length) return;
    await backendJson("PATCH", `/api/hrms/content/quick-links/${encodeURIComponent(all[i].id)}`, { sort: all[j].sort });
    await backendJson("PATCH", `/api/hrms/content/quick-links/${encodeURIComponent(all[j].id)}`, { sort: all[i].sort === all[j].sort ? all[i].sort + (op === "up" ? 1 : -1) : all[i].sort });
  }
  revalidatePath("/", "layout");
}

const Doc = z.object({ title: z.string().trim().min(3, "Give the document a title").max(120), category: z.string().trim().min(2).max(40), description: z.string().trim().max(400).optional() });

export async function saveDocument(_: CState, fd: FormData): Promise<CState> {
  const v = await requirePeopleAdmin();
  const p = Doc.safeParse({ title: fd.get("title"), category: fd.get("category"), description: fd.get("description") || undefined });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const id = String(fd.get("id") ?? "").trim();
  const up = await saveUpload(fd.get("file"), v.id);
  if (up && typeof up === "object") return up;
  if (!up && !id) return { error: "Choose the file to publish (PDF preferred)." };
  if (id) {
    await backendJson("PATCH", `/api/hrms/content/documents/${encodeURIComponent(id)}`, { ...p.data, ...(up ? { fileId: up } : {}), requiresAck: Boolean(fd.get("requiresAck")) });
  } else {
    await backendJson("POST", "/api/hrms/content/documents", { ...p.data, fileId: up, requiresAck: Boolean(fd.get("requiresAck")) });
  }
  await audit({ actorId: v.id, actorLabel: v.name }, id ? "DOCUMENT_UPDATED" : "DOCUMENT_PUBLISHED", "document", id || null, p.data.title);
  revalidatePath("/", "layout");
  return { ok: id ? "Document updated" : "Document published" };
}

export async function documentOp(fd: FormData) {
  const v = await requirePeopleAdmin();
  const id = String(fd.get("id") ?? "").trim();
  const { documents } = await getContentState();
  const d = documents.find((x) => x.id === id);
  if (!d) return;
  await backendJson("PATCH", `/api/hrms/content/documents/${encodeURIComponent(id)}`, { active: !d.active });
  await audit({ actorId: v.id, actorLabel: v.name }, d.active ? "DOCUMENT_ARCHIVED" : "DOCUMENT_RESTORED", "document", id, d.title);
  revalidatePath("/", "layout");
}

export async function acknowledgeDocument(fd: FormData): Promise<{ ok?: string; error?: string }> {
  const v = await requireViewer();
  const id = String(fd.get("id") ?? "").trim();
  const { documents } = await getContentState();
  const d = documents.find((x) => x.id === id && x.active);
  if (!d) return { error: "Document not found." };
  await backendJson("POST", `/api/hrms/content/documents/${encodeURIComponent(id)}/ack`);
  await audit({ actorId: v.id, actorLabel: v.name }, "DOCUMENT_ACKNOWLEDGED", "document", id, d.title);
  revalidatePath("/org/documents");
  return { ok: `Acknowledged “${d.title}”` };
}
