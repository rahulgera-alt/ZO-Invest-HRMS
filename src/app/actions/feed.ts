"use server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { todayIST, addDays } from "@/lib/dates";
import { BADGES } from "@/lib/feed-constants";

export type FState = { ok?: string; error?: string } | undefined;

const Post = z.object({
  kind: z.enum(["post", "poll", "praise", "announcement"]),
  body: z.string().trim().max(2000),
  scope: z.enum(["org", "dept"]),
});

export async function createPost(_: FState, fd: FormData): Promise<FState> {
  const v = await requireViewer();
  const p = Post.safeParse({ kind: fd.get("kind"), body: fd.get("body") ?? "", scope: fd.get("scope") ?? "org" });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const a = p.data;
  const db = await getDb();
  const [me] = await db.select({ dept: t.employees.departmentId }).from(t.employees).where(eq(t.employees.id, v.id));
  const departmentId = a.scope === "dept" ? me?.dept ?? null : null;
  if (a.scope === "dept" && !departmentId) return { error: "You aren't in a department yet, so post to the Organization instead." };
  const payload: t.PostPayload = {};
  let expiresOn: string | null = null;

  if (a.kind === "post") {
    if (a.body.length < 2) return { error: "Write something first." };
  } else if (a.kind === "poll") {
    const options = fd.getAll("option").map((o) => String(o).trim()).filter(Boolean).slice(0, 5);
    if (a.body.length < 3) return { error: "Type the poll question." };
    if (options.length < 2) return { error: "Add at least two options." };
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return { error: "Options must be different." };
    payload.options = options.map((o) => o.slice(0, 80));
    const days = Math.min(30, Math.max(1, Number(fd.get("days")) || 7));
    payload.closesOn = addDays(todayIST(), days);
  } else if (a.kind === "praise") {
    const to = [...new Set(fd.getAll("to").map(Number).filter((n) => n > 0 && n !== v.id))].slice(0, 10);
    if (!to.length) return { error: "Pick who you want to praise." };
    const people = await db.select({ id: t.employees.id }).from(t.employees).where(inArray(t.employees.id, to));
    if (people.length !== to.length) return { error: "Pick colleagues from the list." };
    const badge = String(fd.get("badge"));
    if (!BADGES.some((b) => b.key === badge)) return { error: "Choose a badge." };
    if (a.body.length < 3) return { error: "Say what they did." };
    payload.to = to; payload.badge = badge;
  } else {
    if (!v.isPeopleAdmin) return { error: "Only HR can post announcements." };
    const title = String(fd.get("title") ?? "").trim();
    if (title.length < 3) return { error: "Give the announcement a title." };
    if (a.body.length < 3) return { error: "Write the announcement." };
    payload.title = title.slice(0, 120);
    const exp = String(fd.get("expiresOn") ?? "");
    expiresOn = /^\d{4}-\d{2}-\d{2}$/.test(exp) ? exp : addDays(todayIST(), 14);
    if (expiresOn < todayIST()) return { error: "The end date can't be in the past." };
  }
  const [row] = await db.insert(t.posts).values({ kind: a.kind, authorId: v.id, departmentId, body: a.body, payload, expiresOn }).returning();
  await audit({ actorId: v.id, actorLabel: v.name }, `FEED_${a.kind.toUpperCase()}`, "post", row.id, (payload.title ?? a.body).slice(0, 120));
  revalidatePath("/");
  return { ok: a.kind === "announcement" ? "Announcement published" : a.kind === "praise" ? "Praise posted" : a.kind === "poll" ? "Poll posted" : "Posted" };
}

async function visiblePost(v: { id: number; isPeopleAdmin: boolean }, postId: number) {
  const db = await getDb();
  const [p] = await db.select().from(t.posts).where(eq(t.posts.id, postId));
  if (!p || p.deletedAt) return null;
  if (p.departmentId && !v.isPeopleAdmin) {
    const [me] = await db.select({ dept: t.employees.departmentId }).from(t.employees).where(eq(t.employees.id, v.id));
    if (me?.dept !== p.departmentId) return null;
  }
  return p;
}

export async function deletePost(fd: FormData) {
  const v = await requireViewer();
  const p = await visiblePost(v, Number(fd.get("id")));
  if (!p || (p.authorId !== v.id && !v.isPeopleAdmin)) return { error: "You can only delete your own posts." };
  const db = await getDb();
  await db.update(t.posts).set({ deletedAt: new Date() }).where(eq(t.posts.id, p.id));
  await audit({ actorId: v.id, actorLabel: v.name }, "FEED_DELETED", "post", p.id, p.body.slice(0, 120));
  revalidatePath("/");
  return { ok: "Post deleted" };
}

export async function toggleLike(fd: FormData) {
  const v = await requireViewer();
  const p = await visiblePost(v, Number(fd.get("id")));
  if (!p) return;
  const db = await getDb();
  const w = and(eq(t.postLikes.postId, p.id), eq(t.postLikes.employeeId, v.id));
  const [cur] = await db.select().from(t.postLikes).where(w);
  if (cur) await db.delete(t.postLikes).where(w);
  else await db.insert(t.postLikes).values({ postId: p.id, employeeId: v.id }).onConflictDoNothing();
  revalidatePath("/");
}

export async function addComment(_: FState, fd: FormData): Promise<FState> {
  const v = await requireViewer();
  const body = String(fd.get("body") ?? "").trim();
  if (body.length < 1) return { error: "Write a comment." };
  const p = await visiblePost(v, Number(fd.get("id")));
  if (!p) return { error: "Post not found." };
  const db = await getDb();
  await db.insert(t.postComments).values({ postId: p.id, authorId: v.id, body: body.slice(0, 1000) });
  revalidatePath("/");
  return { ok: "Comment added" };
}

export async function vote(fd: FormData) {
  const v = await requireViewer();
  const p = await visiblePost(v, Number(fd.get("id")));
  const option = Number(fd.get("option"));
  if (!p || p.kind !== "poll" || !p.payload.options?.[option]) return { error: "Poll not found." };
  if (p.payload.closesOn && p.payload.closesOn < todayIST()) return { error: "This poll has closed." };
  const db = await getDb();
  await db.insert(t.pollVotes).values({ postId: p.id, employeeId: v.id, option }).onConflictDoNothing();
  revalidatePath("/");
  return { ok: "Vote recorded" };
}
