import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { canReadFile } from "@/lib/files";
import { DocViewer } from "@/components/doc-viewer";

export const metadata = { title: "Document" };

/** In-page viewer for files that are not published documents (e.g. a document quick link). */
export default async function FileView({ params }: { params: Promise<{ id: string }> }) {
  const v = await requireViewer();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || !(await canReadFile(v, id))) notFound();
  const db = await getDb();
  const [f] = await db.select({ name: t.files.name, mime: t.files.mime, size: t.files.size }).from(t.files).where(eq(t.files.id, id));
  if (!f) notFound();
  return (
    <div className="dv-page">
      <div className="dv-head"><Link href="/" className="dv-back" aria-label="Back to Home">←</Link><div><h2>{f.name.replace(/\.[a-z0-9]+$/i, "")}</h2></div></div>
      <DocViewer fileId={id} name={f.name} mime={f.mime} size={f.size} />
    </div>
  );
}
