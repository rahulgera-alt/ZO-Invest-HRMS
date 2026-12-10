import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { fD } from "@/lib/fmt";
import { AckButton } from "@/components/content-admin";
import { DocViewer } from "@/components/doc-viewer";

export const metadata = { title: "Document" };
const fmtAt = (d: Date) => `${fD(d.toISOString().slice(0, 10))} ${d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}`;

export default async function DocumentView({ params }: { params: Promise<{ id: string }> }) {
  const v = await requireViewer();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const db = await getDb();
  const [d] = await db.select().from(t.documents).where(and(eq(t.documents.id, id), eq(t.documents.active, 1)));
  if (!d) notFound();
  const [[f], [ack], folder] = await Promise.all([
    db.select({ name: t.files.name, mime: t.files.mime, size: t.files.size }).from(t.files).where(eq(t.files.id, d.fileId)),
    db.select().from(t.documentAcks).where(and(eq(t.documentAcks.documentId, d.id), eq(t.documentAcks.employeeId, v.id))),
    db.select({ id: t.documents.id }).from(t.documents).where(and(eq(t.documents.active, 1), eq(t.documents.category, d.category))).orderBy(asc(t.documents.title)),
  ]);
  if (!f) notFound();
  const i = folder.findIndex((x) => x.id === d.id);
  const back = `/org/documents?cat=${encodeURIComponent(d.category)}`;

  return (
    <div className="dv-page">
      <div className="dv-head">
        <Link href={back} className="dv-back" aria-label="Back to documents">←</Link>
        <div><h2>{d.title}</h2><small className="muted">{d.category} · Updated {fD(d.updatedAt.toISOString().slice(0, 10))}</small></div>
      </div>
      {d.description ? <p className="dv-desc">{d.description}</p> : null}
      <DocViewer fileId={d.fileId} name={f.name} mime={f.mime} size={f.size}
        prev={i > 0 ? `/org/documents/${folder[i - 1].id}` : undefined}
        next={i < folder.length - 1 ? `/org/documents/${folder[i + 1].id}` : undefined}
        pos={`${i + 1} / ${folder.length} in ${d.category}`} />
      <div className="dv-foot">
        {d.requiresAck
          ? ack ? <span>✓ You acknowledged this document on {fmtAt(ack.at)}</span>
            : <><span>Please read this document and confirm that you have understood it.</span><AckButton id={d.id} title={d.title} /></>
          : <span className="muted">No acknowledgement needed for this document.</span>}
      </div>
    </div>
  );
}
