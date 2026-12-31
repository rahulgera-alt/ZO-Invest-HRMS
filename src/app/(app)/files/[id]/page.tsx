import Link from "next/link";
import { notFound } from "next/navigation";
import { backendData } from "@/lib/backend";
import { requireViewer } from "@/lib/auth/current";
import { canReadFile } from "@/lib/files";
import { DocViewer } from "@/components/doc-viewer";

export const metadata = { title: "Document" };

export default async function FileView({ params }: { params: Promise<{ id: string }> }) {
  const v = await requireViewer();
  const id = (await params).id.trim();
  if (!id || !(await canReadFile(v, id))) notFound();
  let f: { name: string; mime: string; size: number };
  try {
    f = await backendData<{ name: string; mime: string; size: number }>(`/api/hrms/files/${encodeURIComponent(id)}/meta`);
  } catch {
    notFound();
  }
  return (
    <div className="dv-page">
      <div className="dv-head"><Link href="/" className="dv-back" aria-label="Back to Home">←</Link><div><h2>{f.name.replace(/\.[a-z0-9]+$/i, "")}</h2></div></div>
      <DocViewer fileId={id} name={f.name} mime={f.mime} size={f.size} />
    </div>
  );
}
