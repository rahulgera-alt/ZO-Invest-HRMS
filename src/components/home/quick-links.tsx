"use client";
import Link from "next/link";
import { useState } from "react";
import { Modal } from "@/components/time/modal";

export type QL = { id: number; title: string; kind: "link" | "form" | "file"; url: string | null };

/** Google Form share links → embeddable URL. */
function embed(url: string) {
  try {
    const u = new URL(url);
    if (u.hostname === "docs.google.com" && u.pathname.includes("/forms/")) { u.searchParams.set("embedded", "true"); return u.toString(); }
  } catch { /* not a URL */ }
  return url;
}

/** Purple "Quick Links" tile: links open in a new tab, documents in the viewer, Google Forms inside the HRMS. */
export function QuickLinksTile({ links, manage }: { links: QL[]; manage: boolean }) {
  const [form, setForm] = useState<QL | null>(null);
  return (
    <div className="tile t-links">
      <div className="t-h"><span>Quick Links</span>{manage ? <Link href="/admin/content">Manage</Link> : null}</div>
      {links.length ? (
        <div className="ql">
          {links.map((l) => {
            if (!l.url) return null;
            const ic = l.kind === "file" ? "📄" : l.kind === "form" ? "📝" : null;
            if (l.kind === "form") return <button key={l.id} type="button" onClick={() => setForm(l)} title="Opens the form here">{l.title}{ic ? <i>{ic}</i> : null}</button>;
            if (l.kind === "file") return <Link key={l.id} href={l.url} title="Opens the document">{l.title}<i>{ic}</i></Link>;
            if (l.url.startsWith("/")) return <Link key={l.id} href={l.url}>{l.title}</Link>;
            return <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer">{l.title}</a>;
          })}
        </div>
      ) : <div className="ql-empty">No quick links yet.{manage ? " Add links, documents or Google Forms from Manage." : ""}</div>}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.title ?? ""} wide>
        {form?.url ? (
          <>
            <iframe className="form-frame" src={embed(form.url)} title={form.title} />
            <div className="drawer-f"><a className="btn out" href={form.url} target="_blank" rel="noopener noreferrer">Open in new tab</a><button type="button" className="btn pri" onClick={() => setForm(null)}>Close</button></div>
          </>
        ) : null}
      </Modal>
    </div>
  );
}
