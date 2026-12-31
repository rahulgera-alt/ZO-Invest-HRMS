import "server-only";
import { getContentState, getCoreState } from "@/lib/api-store";
import type * as T from "@/lib/types";
import type { Viewer } from "@/lib/auth/current";
import { todayIST } from "@/lib/dates";

export type FeedPost = {
  id: string; kind: T.PostKind; body: string; at: string; mine: boolean; canDelete: boolean;
  author: { id: string; name: string; designation: string | null };
  title?: string; badge?: string; to?: { id: string; name: string }[];
  options?: { label: string; votes: number }[]; myVote: number | null; closesOn?: string; closed: boolean;
  likes: number; liked: boolean; comments: { id: string; name: string; body: string; at: string }[];
  dept: string | null;
};

export async function loadFeed(v: Viewer, scope: "org" | "dept") {
  const [{ employees, departments }, { posts: allPosts }] = await Promise.all([getCoreState(), getContentState()]);
  const me = employees.find((e) => e.id === v.id);
  const myDept = me?.departmentId ?? null;
  const today = todayIST();
  const live = allPosts.filter((p) => !p.deletedAt);
  const rows = live
    .filter((p) => p.kind !== "announcement")
    .filter((p) => (scope === "dept" ? Boolean(myDept && p.departmentId === myDept) : !p.departmentId || p.departmentId === myDept))
    .slice(0, 30);
  const ann = live.filter((p) => p.kind === "announcement" && (!p.expiresOn || p.expiresOn >= today)).slice(0, 5);
  const who = new Map(employees.map((p) => [p.id, p]));
  const name = (id: string) => who.get(id)?.displayName ?? "Former employee";

  const posts: FeedPost[] = rows.map((r) => {
    const closed = !!r.payload.closesOn && r.payload.closesOn < today;
    return {
      id: r.id, kind: r.kind, body: r.body, at: r.createdAt.toISOString(), mine: r.authorId === v.id, canDelete: r.authorId === v.id || v.isPeopleAdmin,
      author: { id: r.authorId, name: r.authorName || name(r.authorId), designation: who.get(r.authorId)?.designation ?? null },
      badge: r.payload.badge, to: r.payload.to?.map((id) => ({ id, name: name(id) })),
      options: r.payload.options?.map((label, i) => ({ label, votes: r.votes.filter((x) => x.option === i).length })),
      myVote: r.votes.find((x) => x.employeeId === v.id)?.option ?? null, closesOn: r.payload.closesOn, closed,
      likes: r.likes.length, liked: r.likes.includes(v.id),
      comments: r.comments.map((c) => ({ id: c.id, name: c.authorName || name(c.authorId), body: c.body, at: c.createdAt.toISOString() })),
      dept: r.departmentId ? departments.find((d) => d.id === r.departmentId)?.name ?? null : null,
    };
  });
  const announcements = ann
    .filter((a) => !a.departmentId || a.departmentId === myDept || v.isPeopleAdmin)
    .map((a) => ({ id: a.id, title: a.payload.title ?? "Announcement", body: a.body, until: a.expiresOn ?? today, by: a.authorName || name(a.authorId), at: a.createdAt.toISOString() }));
  const d = myDept ? departments.find((x) => x.id === myDept) : null;
  const parent = d?.parentId ? departments.find((x) => x.id === d.parentId) : null;
  const deptLabel = d ? (parent ? `${parent.name} > ${d.name}` : d.name) : null;
  return { posts, announcements, deptLabel };
}

export async function activeColleagues() {
  const { employees } = await getCoreState();
  return employees.filter((e) => e.status !== "exited").sort((a, b) => a.displayName.localeCompare(b.displayName)).map((e) => ({ id: e.id, name: e.displayName }));
}

export async function quickLinksFor(all = false) {
  const { quickLinks, documents } = await getContentState();
  const docOf = new Map(documents.filter((d) => d.active).map((d) => [d.fileId, d.id]));
  const fileUrl = (fileId: string | null) => (fileId ? (docOf.has(fileId) ? `/org/documents/${docOf.get(fileId)}` : `/files/${fileId}`) : null);
  return (all ? quickLinks : quickLinks.filter((r) => r.active)).map((r) => ({ id: r.id, title: r.title, kind: r.kind, url: r.kind === "file" ? fileUrl(r.fileId) : r.url, active: !!r.active }));
}
