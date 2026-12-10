import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, ne, or } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { Viewer } from "@/lib/auth/current";
import { todayIST } from "@/lib/dates";

export type FeedPost = {
  id: number; kind: t.PostKind; body: string; at: string; mine: boolean; canDelete: boolean;
  author: { id: number; name: string; designation: string | null };
  title?: string; badge?: string; to?: { id: number; name: string }[];
  options?: { label: string; votes: number }[]; myVote: number | null; closesOn?: string; closed: boolean;
  likes: number; liked: boolean; comments: { id: number; name: string; body: string; at: string }[];
  dept: string | null;
};

/** Feed for Home: the whole organisation, or the viewer's department. Announcements are listed separately. */
export async function loadFeed(v: Viewer, scope: "org" | "dept") {
  const db = await getDb();
  const [me] = await db.select({ dept: t.employees.departmentId }).from(t.employees).where(eq(t.employees.id, v.id));
  const myDept = me?.dept ?? null;
  const scopeWhere = scope === "dept"
    ? (myDept ? eq(t.posts.departmentId, myDept) : eq(t.posts.id, -1))
    : (myDept ? or(isNull(t.posts.departmentId), eq(t.posts.departmentId, myDept)) : isNull(t.posts.departmentId));
  const today = todayIST();
  const [rows, ann] = await Promise.all([
    db.select().from(t.posts).where(and(isNull(t.posts.deletedAt), ne(t.posts.kind, "announcement"), scopeWhere)).orderBy(desc(t.posts.createdAt)).limit(30),
    db.select().from(t.posts).where(and(isNull(t.posts.deletedAt), eq(t.posts.kind, "announcement"), gte(t.posts.expiresOn, today))).orderBy(desc(t.posts.createdAt)).limit(5),
  ]);
  const ids = rows.map((r) => r.id);
  const [likes, comments, votes, people, depts] = await Promise.all([
    ids.length ? db.select().from(t.postLikes).where(inArray(t.postLikes.postId, ids)) : [],
    ids.length ? db.select().from(t.postComments).where(inArray(t.postComments.postId, ids)).orderBy(asc(t.postComments.createdAt)) : [],
    ids.length ? db.select().from(t.pollVotes).where(inArray(t.pollVotes.postId, ids)) : [],
    db.select({ id: t.employees.id, name: t.employees.displayName, designation: t.employees.designation }).from(t.employees),
    db.select().from(t.departments),
  ]);
  const who = new Map(people.map((p) => [p.id, p]));
  const name = (id: number) => who.get(id)?.name ?? "Former employee";
  const posts: FeedPost[] = rows.map((r) => {
    const pv = votes.filter((x) => x.postId === r.id);
    const closed = !!r.payload.closesOn && r.payload.closesOn < today;
    return {
      id: r.id, kind: r.kind, body: r.body, at: r.createdAt.toISOString(), mine: r.authorId === v.id, canDelete: r.authorId === v.id || v.isPeopleAdmin,
      author: { id: r.authorId, name: name(r.authorId), designation: who.get(r.authorId)?.designation ?? null },
      badge: r.payload.badge, to: r.payload.to?.map((id) => ({ id, name: name(id) })),
      options: r.payload.options?.map((label, i) => ({ label, votes: pv.filter((x) => x.option === i).length })),
      myVote: pv.find((x) => x.employeeId === v.id)?.option ?? null, closesOn: r.payload.closesOn, closed,
      likes: likes.filter((l) => l.postId === r.id).length, liked: likes.some((l) => l.postId === r.id && l.employeeId === v.id),
      comments: comments.filter((c) => c.postId === r.id).map((c) => ({ id: c.id, name: name(c.authorId), body: c.body, at: c.createdAt.toISOString() })),
      dept: r.departmentId ? depts.find((d) => d.id === r.departmentId)?.name ?? null : null,
    };
  });
  const announcements = ann.filter((a) => !a.departmentId || a.departmentId === myDept || v.isPeopleAdmin).map((a) => ({
    id: a.id, title: a.payload.title ?? "Announcement", body: a.body, until: a.expiresOn!, by: name(a.authorId), at: a.createdAt.toISOString(),
  }));
  // "Human Resources > Human Resources Management" style label for the department tab
  const d = myDept ? depts.find((x) => x.id === myDept) : null;
  const parent = d?.parentId ? depts.find((x) => x.id === d.parentId) : null;
  const deptLabel = d ? (parent ? `${parent.name} > ${d.name}` : d.name) : null;
  return { posts, announcements, deptLabel };
}

export async function activeColleagues() {
  const db = await getDb();
  return db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.displayName));
}

export async function quickLinksFor(all = false) {
  const db = await getDb();
  const [rows, docs] = await Promise.all([
    db.select().from(t.quickLinks).orderBy(asc(t.quickLinks.sort), asc(t.quickLinks.id)),
    db.select({ id: t.documents.id, fileId: t.documents.fileId }).from(t.documents).where(eq(t.documents.active, 1)),
  ]);
  // Document links open in the in-page viewer: the policy page when the file is a published document.
  const docOf = new Map(docs.map((d) => [d.fileId, d.id]));
  const fileUrl = (fileId: number | null) => (fileId ? (docOf.has(fileId) ? `/org/documents/${docOf.get(fileId)}` : `/files/${fileId}`) : null);
  return (all ? rows : rows.filter((r) => r.active)).map((r) => ({ id: r.id, title: r.title, kind: r.kind, url: r.kind === "file" ? fileUrl(r.fileId) : r.url, active: !!r.active }));
}
