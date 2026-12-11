import Link from "next/link";
import { I } from "@/components/icons";

export const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${(n / 1024).toFixed(2)} KB`);

/** Keka-style in-page viewer: dark frame, file name, prev/next, download, the file itself. */
export function DocViewer({ fileId, name, mime, size, prev, next, pos, back }: {
  fileId: number; name: string; mime: string; size: number;
  prev?: string; next?: string; pos?: string; back?: string;
}) {
  const src = `/api/files/${fileId}`;
  const pdf = mime === "application/pdf";
  return (
    <div className="dv">
      <div className="dv-bar">
        {back ? <Link href={back} className="dv-backin" aria-label="Back to documents">← Documents</Link> : null}
        {prev ? <Link href={prev} className="dv-nav" aria-label="Previous document">‹</Link> : <span className="dv-nav off">‹</span>}
        <span className="dv-name" title={name}>{name}</span>
        <span className="dv-meta">{pos ? `${pos} · ` : ""}{kb(size)}</span>
        <a className="dv-dl" href={`${src}?download=1`} aria-label="Download" data-tip="Download">⤓</a>
        {next ? <Link href={next} className="dv-nav" aria-label="Next document">›</Link> : <span className="dv-nav off">›</span>}
      </div>
      <div className="dv-body">
        {pdf ? <iframe src={`${src}#navpanes=0&zoom=85`} title={name} />
          : mime.startsWith("image/") ? <div className="dv-img">
            {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-checked file; next/image can't optimise it */}
            <img src={src} alt={name} />
          </div>
          : mime === "text/plain" || mime === "text/csv" ? <iframe src={src} title={name} className="dv-text" />
          : <div className="dv-none"><I.doc /><p>This file type can’t be previewed in the browser.</p><a className="btn pri" href={`${src}?download=1`}>Download {name}</a></div>}
      </div>
    </div>
  );
}
