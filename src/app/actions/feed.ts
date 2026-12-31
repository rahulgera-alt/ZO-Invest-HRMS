"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { deptMap, getCoreState } from "@/lib/api-store";
import type * as T from "@/lib/types";
import { requireViewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { todayIST, addDays } from "@/lib/dates";
import { BADGES } from "@/lib/feed-constants";

export type FState = { ok?: string; error?: string } | undefined;
const Post = z.object({ kind: z.enum(["post", "poll", "praise", "announcement"]), body: z.string().trim().max(2000), scope: z.enum(["org", "dept"]) });

export async function createPost(_: FState, fd: FormData): Promise<FState> {
  const v = await requireViewer();
  const p = Post.safeParse({ kind: fd.get("kind"), body: fd.get("body") ?? "", scope: fd.get("scope") ?? "org" });
  if (!p.success) return { error: p.error.issues[0]?.message };
  const a = p.data;
  const { employees, departments } = await getCoreState();
  const me = employees.find((e) => e.id === v.id);
  const departmentId = a.scope === "dept" ? me?.departmentId ?? null : null;
  if (a.scope === "dept" && !departmentId) return { error: "You aren't in a department yet, so post to the Organization instead." };
  const payload: T.PostPayload = {};
  let expiresOn: string | undefined;
  if (a.kind === "post") { if (a.body.length < 2) return { error: "Write something first." }; }
  else if (a.kind === "poll") {
    const options = fd.getAll("option").map((o) => String(o).trim()).filter(Boolean).slice(0, 5);
    if (a.body.length < 3 || options.length < 2) return { error: "Type a question and at least two options." };
    payload.options = options.map((o) => o.slice(0, 80));
    payload.closesOn = addDays(todayIST(), Math.min(30, Math.max(1, Number(fd.get("days")) || 7)));
  } else if (a.kind === "praise") {
    const to = [...new Set(fd.getAll("to").map((o) => String(o).trim()).filter((x) => x && x !== v.id))].slice(0, 10);
    if (!to.length) return { error: "Pick who you want to praise." };
    const badge = String(fd.get("badge"));
    if (!BADGES.some((b) => b.key === badge)) return { error: "Choose a badge." };
    payload.to = to; payload.badge = badge;
  } else {
    if (!v.isPeopleAdmin) return { error: "Only HR can post announcements." };
    const title = String(fd.get("title") ?? "").trim();
    if (title.length < 3) return { error: "Give the announcement a title." };
    payload.title = title.slice(0, 120);
    const exp = String(fd.get("expiresOn") ?? "");
    expiresOn = /^\d{4}-\d{2}-\d{2}$/.test(exp) ? exp : addDays(todayIST(), 14);
  }
  const department = departmentId ? deptMap(departments).get(departmentId)?.name : undefined;
  const row = await backendJson<{ externalId: string }>("POST", "/api/hrms/content/posts", { kind: a.kind, department, body: a.body, payload, expiresOn });
  await audit({ actorId: v.id, actorLabel: v.name }, `FEED_${a.kind.toUpperCase()}`, "post", row.externalId, (payload.title ?? a.body).slice(0, 120));
  revalidatePath("/");
  return { ok: a.kind === "announcement" ? "Announcement published" : "Posted" };
}

export async function deletePost(fd: FormData) {
  const v = await requireViewer();
  const id = String(fd.get("id") ?? "").trim();
  await backendJson("DELETE", `/api/hrms/content/posts/${encodeURIComponent(id)}`);
  await audit({ actorId: v.id, actorLabel: v.name }, "FEED_DELETED", "post", id, "Deleted post");
  revalidatePath("/");
  return { ok: "Post deleted" };
}

export async function toggleLike(fd: FormData) {
  await requireViewer();
  await backendJson("POST", `/api/hrms/content/posts/${encodeURIComponent(String(fd.get("id") ?? "").trim())}/like`);
  revalidatePath("/");
}

export async function addComment(_: FState, fd: FormData): Promise<FState> {
  await requireViewer();
  const body = String(fd.get("body") ?? "").trim();
  if (!body) return { error: "Write a comment." };
  await backendJson("POST", `/api/hrms/content/posts/${encodeURIComponent(String(fd.get("id") ?? "").trim())}/comments`, { body: body.slice(0, 1000) });
  revalidatePath("/");
  return { ok: "Comment added" };
}

export async function vote(fd: FormData) {
  await requireViewer();
  await backendJson("POST", `/api/hrms/content/posts/${encodeURIComponent(String(fd.get("id") ?? "").trim())}/vote`, { option: Number(fd.get("option")) });
  revalidatePath("/");
  return { ok: "Vote recorded" };
}
