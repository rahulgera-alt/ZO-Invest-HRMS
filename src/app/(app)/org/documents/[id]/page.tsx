import { notFound } from "next/navigation";
import { backendData } from "@/lib/backend";
import { getContentState } from "@/lib/api-store";
import { requireViewer } from "@/lib/auth/current";
import { fD } from "@/lib/fmt";
import { AckButton } from "@/components/content-admin";
import { DocViewer } from "@/components/doc-viewer";

export const metadata = { title: "Document" };
const fmtAt = (d: Date) => `${fD(d.toISOString().slice(0, 10))} ${d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}`;

export default async function DocumentView({ params }: { params: Promise<{ id: string }> }) {
  const v = await requireViewer();
  const id = (await params).id.trim();
  if (!id) notFound();
  const { documents } = await getContentState();
  const d = documents.find((x) => x.id === id && x.active);
  if (!d) notFound();
  let f: { name: string; mime: string; size: number };
  try {
    f = await backendData<{ name: string; mime: string; size: number }>(`/api/hrms/files/${encodeURIComponent(d.fileId)}/meta`);
  } catch {
    notFound();
  }
  const ack = d.acks.find((a) => a.employeeId === v.id);
  const folder = documents.filter((x) => x.active && x.category === d.category).sort((a, b) => a.title.localeCompare(b.title));
  const i = folder.findIndex((x) => x.id === d.id);
  const back = `/org/documents?cat=${encodeURIComponent(d.category)}`;

  return (
    <div className="dv-page">
      <DocViewer back={back} fileId={d.fileId} name={f.name} mime={f.mime} size={f.size}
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
