import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { fD, plural } from "@/lib/fmt";
import { kb } from "@/components/doc-viewer";

export const metadata = { title: "Documents" };

function Folder() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M3 10h18" /></svg>;
}

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ cat?: string; q?: string }> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const db = await getDb();
  const [docs, files, mine] = await Promise.all([
    db.select().from(t.documents).where(eq(t.documents.active, 1)).orderBy(asc(t.documents.title)),
    db.select({ id: t.files.id, size: t.files.size }).from(t.files),
    db.select().from(t.documentAcks).where(eq(t.documentAcks.employeeId, v.id)),
  ]);
  const size = new Map(files.map((f) => [f.id, f.size]));
  const acked = new Map(mine.map((a) => [a.documentId, a.at]));
  const cats = [...new Set(docs.map((d) => d.category))].sort();
  const q = (sp.q ?? "").trim().toLowerCase();
  const count = (c: string) => docs.filter((d) => d.category === c).length;
  const biggest = [...cats].sort((a, b) => count(b) - count(a))[0];
  const cat = q ? null : sp.cat && cats.includes(sp.cat) ? sp.cat : biggest;
  const shown = docs.filter((d) => (q ? `${d.title} ${d.description ?? ""} ${d.category}`.toLowerCase().includes(q) : d.category === cat));
  const toAck = docs.filter((d) => d.requiresAck && !acked.has(d.id));

  return (
    <>
      <div className="od-h">
        <div><h2>Organization documents</h2><p>Documents in these folders are uploaded by the admin. All of them are available for every employee to view.</p></div>
        {v.isPeopleAdmin ? <Link className="btn out" href="/admin/content">Manage documents</Link> : null}
      </div>
      {toAck.length ? <div className="alert warn" style={{ marginBottom: 16 }}>{toAck.length} document{toAck.length > 1 ? "s need" : " needs"} your acknowledgement: {toAck.map((d, i) => <span key={d.id}>{i ? ", " : ""}<Link href={`/org/documents/${d.id}`}>{d.title}</Link></span>)}.</div> : null}
      <div className="od">
        <aside className="card od-side">
          <form><input className="inp" name="q" defaultValue={sp.q} placeholder="Search" aria-label="Search documents" /></form>
          {cats.map((c) => (
            <Link key={c} href={`/org/documents?cat=${encodeURIComponent(c)}`} className={`od-f ${c === cat ? "on" : ""}`}>
              <Folder /><span>{c}<small>{plural(count(c), "document")}</small></span>
            </Link>
          ))}
        </aside>
        <section className="card od-main">
          <div className="od-title"><span className="od-fi"><Folder /></span>{q ? `Search results for “${sp.q}”` : cat ?? "No folders yet"}</div>
          <div>
            <table className="grid od-t">
              <colgroup><col style={{ width: "30%" }} /><col />{q ? <col style={{ width: 120 }} /> : null}<col style={{ width: 150 }} /><col style={{ width: 80 }} /><col style={{ width: 112 }} /></colgroup>
              <thead><tr><th>Document title</th><th>Description</th>{q ? <th>Folder</th> : null}<th>Acknowledgement</th><th>Size</th><th>Last updated</th></tr></thead>
              <tbody>
                {shown.map((d) => {
                  const at = acked.get(d.id);
                  return (
                    <tr key={d.id}>
                      <td><Link href={`/org/documents/${d.id}`}>{d.title}</Link></td>
                      <td className="od-d" title={d.description ?? ""}><span>{d.description}</span></td>
                      {q ? <td>{d.category}</td> : null}
                      <td>{d.requiresAck ? at ? <span className="pill Approved" data-tip={`On ${fD(at.toISOString().slice(0, 10))}`}>Acknowledged</span> : <span className="pill Pending">Required</span> : "No"}</td>
                      <td>{size.has(d.fileId) ? kb(size.get(d.fileId)!) : "—"}</td>
                      <td>{fD(d.updatedAt.toISOString().slice(0, 10))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!shown.length ? <div className="empty">No documents {q ? "match your search" : "in this folder"}.</div> : null}
          </div>
        </section>
      </div>
    </>
  );
}
