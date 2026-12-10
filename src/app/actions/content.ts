"use server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requirePeopleAdmin, requireViewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { saveUpload } from "@/lib/files";

export type CState = { ok?: string; error?: string } | undefined;

const Link = z.object({
  title: z.string().trim().min(2, "Give the link a title").max(60),
  kind: z.enum(["link", "form", "file"]),
  url: z.string().trim().max(1000).optional(),
});

/** Internal paths (/me/leave) or http(s)/mailto URLs only — never javascript: or data:. */
function safeUrl(u: string) {
  if (u.startsWith("/") && !u.startsWith("//")) return u;
  try { const x = new URL(u); return ["http:", "https:", "mailto:"].includes(x.protocol) ? x.toString() : null; } catch { return null; }
}

export async function saveQuickLink(_: CState, fd: FormData): Promise<CState> {
  const v = await requirePeopleAdmin();
  const p = Link.safeParse({ title: fd.get("title"), kind: fd.get("kind"), url: fd.get("url") || undefined });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const a = p.data;
  const id = Number(fd.get("id")) || 0;
  let url: string | null = null, fileId: number | null = null;
  if (a.kind === "file") {
    const up = await saveUpload(fd.get("file"), v.id);
    if (up && typeof up === "object") return up;
    fileId = up;
    if (!fileId && !id) return { error: "Choose a document to upload." };
  } else {
    url = a.url ? safeUrl(a.url) : null;
    if (!url) return { error: a.kind === "form" ? "Paste the Google Form link (https://docs.google.com/forms/…)." : "Enter a full link starting with https://, mailto: or a page path like /org/documents." };
    if (a.kind === "form" && !/^https:\/\/(docs\.google\.com\/forms|forms\.gle)\//.test(url)) return { error: "That doesn't look like a Google Form link. Use type “Link” for other sites." };
  }
  const db = await getDb();
  if (id) {
    const [cur] = await db.select().from(t.quickLinks).where(eq(t.quickLinks.id, id));
    if (!cur) return { error: "Link not found." };
    await db.update(t.quickLinks).set({ title: a.title, kind: a.kind, url, fileId: a.kind === "file" ? fileId ?? cur.fileId : null }).where(eq(t.quickLinks.id, id));
  } else {
    const all = await db.select({ sort: t.quickLinks.sort }).from(t.quickLinks);
    await db.insert(t.quickLinks).values({ title: a.title, kind: a.kind, url, fileId, sort: Math.max(0, ...all.map((x) => x.sort)) + 1, createdById: v.id });
  }
  await audit({ actorId: v.id, actorLabel: v.name }, id ? "QUICKLINK_UPDATED" : "QUICKLINK_ADDED", "quick_link", id || null, `${a.title} (${a.kind})`);
  revalidatePath("/", "layout");
  return { ok: id ? "Quick link updated" : "Quick link added" };
}

export async function quickLinkOp(fd: FormData) {
  const v = await requirePeopleAdmin();
  const id = Number(fd.get("id"));
  const op = String(fd.get("op"));
  const db = await getDb();
  const all = (await db.select().from(t.quickLinks)).sort((a, b) => a.sort - b.sort);
  const i = all.findIndex((x) => x.id === id);
  if (i < 0) return;
  if (op === "delete") {
    await db.delete(t.quickLinks).where(eq(t.quickLinks.id, id));
    await audit({ actorId: v.id, actorLabel: v.name }, "QUICKLINK_DELETED", "quick_link", id, all[i].title);
  } else if (op === "toggle") {
    await db.update(t.quickLinks).set({ active: all[i].active ? 0 : 1 }).where(eq(t.quickLinks.id, id));
  } else if (op === "up" || op === "down") {
    const j = op === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= all.length) return;
    await db.update(t.quickLinks).set({ sort: all[j].sort }).where(eq(t.quickLinks.id, all[i].id));
    await db.update(t.quickLinks).set({ sort: all[i].sort === all[j].sort ? all[i].sort + (op === "up" ? 1 : -1) : all[i].sort }).where(eq(t.quickLinks.id, all[j].id));
  }
  revalidatePath("/", "layout");
}

const Doc = z.object({
  title: z.string().trim().min(3, "Give the document a title").max(120),
  category: z.string().trim().min(2).max(40),
  description: z.string().trim().max(400).optional(),
});

export async function saveDocument(_: CState, fd: FormData): Promise<CState> {
  const v = await requirePeopleAdmin();
  const p = Doc.safeParse({ title: fd.get("title"), category: fd.get("category"), description: fd.get("description") || undefined });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const id = Number(fd.get("id")) || 0;
  const up = await saveUpload(fd.get("file"), v.id);
  if (up && typeof up === "object") return up;
  if (!up && !id) return { error: "Choose the file to publish (PDF preferred)." };
  const requiresAck = fd.get("requiresAck") ? 1 : 0;
  const db = await getDb();
  if (id) {
    const set: Partial<typeof t.documents.$inferInsert> = { ...p.data, description: p.data.description ?? null, requiresAck, updatedAt: new Date() };
    if (up) set.fileId = up;
    await db.update(t.documents).set(set).where(eq(t.documents.id, id));
    // A new file version needs fresh acknowledgements.
    if (up) await db.delete(t.documentAcks).where(eq(t.documentAcks.documentId, id));
  } else {
    await db.insert(t.documents).values({ ...p.data, description: p.data.description ?? null, requiresAck, fileId: up as number, publishedById: v.id });
  }
  await audit({ actorId: v.id, actorLabel: v.name }, id ? "DOCUMENT_UPDATED" : "DOCUMENT_PUBLISHED", "document", id || null, `${p.data.title}${up && id ? " (new version, acknowledgements reset)" : ""}`);
  revalidatePath("/", "layout");
  return { ok: id ? "Document updated" : "Document published" };
}

export async function documentOp(fd: FormData) {
  const v = await requirePeopleAdmin();
  const id = Number(fd.get("id"));
  const db = await getDb();
  const [d] = await db.select().from(t.documents).where(eq(t.documents.id, id));
  if (!d) return;
  await db.update(t.documents).set({ active: d.active ? 0 : 1, updatedAt: new Date() }).where(eq(t.documents.id, id));
  await audit({ actorId: v.id, actorLabel: v.name }, d.active ? "DOCUMENT_ARCHIVED" : "DOCUMENT_RESTORED", "document", id, d.title);
  revalidatePath("/", "layout");
}

export async function acknowledgeDocument(fd: FormData): Promise<{ ok?: string; error?: string }> {
  const v = await requireViewer();
  const id = Number(fd.get("id"));
  const db = await getDb();
  const [d] = await db.select().from(t.documents).where(and(eq(t.documents.id, id), eq(t.documents.active, 1)));
  if (!d) return { error: "Document not found." };
  await db.insert(t.documentAcks).values({ documentId: id, employeeId: v.id }).onConflictDoNothing();
  await audit({ actorId: v.id, actorLabel: v.name }, "DOCUMENT_ACKNOWLEDGED", "document", id, d.title);
  revalidatePath("/org/documents");
  return { ok: `Acknowledged “${d.title}”` };
}
