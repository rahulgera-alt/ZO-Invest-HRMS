import { asc, eq, ne, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { quickLinksFor } from "@/lib/feed";
import { fD } from "@/lib/fmt";
import { QuickLinksAdmin, DocumentsAdmin } from "@/components/content-admin";

export const metadata = { title: "Home & documents" };

export default async function ContentAdmin() {
  await requirePeopleAdmin();
  const db = await getDb();
  const [links, docs, acks, [{ n }]] = await Promise.all([
    quickLinksFor(true),
    db.select().from(t.documents).orderBy(asc(t.documents.category), asc(t.documents.title)),
    db.select({ doc: t.documentAcks.documentId, n: sql<number>`count(*)::int` }).from(t.documentAcks)
      .innerJoin(t.employees, eq(t.documentAcks.employeeId, t.employees.id)).where(ne(t.employees.status, "exited")).groupBy(t.documentAcks.documentId),
    db.select({ n: sql<number>`count(*)::int` }).from(t.employees).where(ne(t.employees.status, "exited")),
  ]);
  const ackBy = new Map(acks.map((a) => [a.doc, Number(a.n)]));
  return (
    <>
      <div className="sec-title" style={{ marginTop: 0 }}>Home &amp; documents <small>Quick links on everyone&apos;s Home page, and the policies under Org → Documents</small></div>
      <QuickLinksAdmin links={links} />
      <div style={{ height: 20 }} />
      <DocumentsAdmin headcount={Number(n)} docs={docs.map((d) => ({
        id: d.id, title: d.title, category: d.category, description: d.description, url: `/api/files/${d.fileId}`, requiresAck: !!d.requiresAck,
        active: !!d.active, acks: ackBy.get(d.id) ?? 0, updated: fD(d.updatedAt.toISOString().slice(0, 10)),
      }))} />
    </>
  );
}
