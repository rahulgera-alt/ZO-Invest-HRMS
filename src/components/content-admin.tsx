"use client";
import { useFormAction } from "@/components/use-form";
import { useState, useTransition } from "react";
import { saveQuickLink, quickLinkOp, saveDocument, documentOp, acknowledgeDocument, type CState } from "@/app/actions/content";
import { toast } from "@/components/toast";
import { Modal } from "@/components/time/modal";

type QL = { id: number; title: string; kind: "link" | "form" | "file"; url: string | null; active: boolean };
const KIND = { link: "Hyperlink", form: "Google Form", file: "Document" } as const;

function QuickLinkForm({ link, onDone }: { link?: QL; onDone: () => void }) {
  const [kind, setKind] = useState<QL["kind"]>(link?.kind ?? "link");
  const [state, action, pending] = useFormAction<CState>(async (prev, fd) => {
    const r = await saveQuickLink(prev, fd);
    if (r?.ok) { toast(r.ok); onDone(); }
    return r;
  }, undefined);
  return (
    <form onSubmit={action}>
      {link ? <input type="hidden" name="id" value={link.id} /> : null}
      <div className="modal-b regf">
        <div><label htmlFor="ql-t">Title <span className="req">*</span></label><input id="ql-t" className="inp" name="title" defaultValue={link?.title} maxLength={60} required autoFocus placeholder="e.g. Employee Referral" /></div>
        <div><label>Type</label>
          <div className="segbtn" role="radiogroup">
            {(["link", "form", "file"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{KIND[k]}</button>
            ))}
          </div>
          <input type="hidden" name="kind" value={kind} />
        </div>
        {kind === "file" ? (
          <div><label htmlFor="ql-f">Document {link?.kind === "file" ? "(leave empty to keep the current file)" : <span className="req">*</span>}</label>
            <input id="ql-f" className="inp" type="file" name="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.txt" />
            <div className="muted small" style={{ marginTop: 6 }}>PDF, Word, Excel, PowerPoint, image or text · up to 4 MB. Opens in a new tab.</div></div>
        ) : (
          <div><label htmlFor="ql-u">{kind === "form" ? "Google Form link" : "Link"} <span className="req">*</span></label>
            <input id="ql-u" className="inp" name="url" defaultValue={link?.kind !== "file" ? link?.url ?? "" : ""} required
              placeholder={kind === "form" ? "https://docs.google.com/forms/d/e/…/viewform" : "https://… · mailto:… · or a page like /me/leave"} />
            <div className="muted small" style={{ marginTop: 6 }}>{kind === "form" ? "Use the form's Send → link. It opens inside the HRMS so people can fill it without leaving." : "External links open in a new tab; HRMS pages (starting with /) open in place."}</div></div>
        )}
        <div className={`err ${state?.error ? "show" : ""}`} role="alert">{state?.error}</div>
      </div>
      <div className="drawer-f"><button type="button" className="btn out" onClick={onDone}>Cancel</button><button className="btn pri" disabled={pending}>{pending ? <span className="spinner" /> : link ? "Save" : "Add link"}</button></div>
    </form>
  );
}

export function QuickLinksAdmin({ links }: { links: QL[] }) {
  const [edit, setEdit] = useState<QL | "new" | null>(null);
  const [busy, start] = useTransition();
  const op = (id: number, o: string) => start(async () => { const fd = new FormData(); fd.set("id", String(id)); fd.set("op", o); await quickLinkOp(fd); if (o === "delete") toast("Quick link removed"); });
  return (
    <div className="card">
      <div className="card-h"><h3>Quick Links</h3><span className="count">{links.length}</span><button type="button" className="btn pri sm" style={{ marginLeft: "auto" }} onClick={() => setEdit("new")}>Add quick link</button></div>
      {links.length ? (
        <table className="grid"><thead><tr><th>Title</th><th>Type</th><th>Opens</th><th>Shown</th><th /></tr></thead>
          <tbody>{links.map((l, i) => (
            <tr key={l.id} style={{ opacity: l.active ? 1 : 0.55 }}>
              <td><b style={{ fontWeight: 500 }}>{l.title}</b></td>
              <td><span className="pill neutral">{KIND[l.kind]}</span></td>
              <td style={{ maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.url ? <a href={l.url} target="_blank" rel="noopener noreferrer">{l.kind === "file" ? "View document" : l.url}</a> : "—"}</td>
              <td><button type="button" className="linkbtn" disabled={busy} onClick={() => op(l.id, "toggle")}>{l.active ? "Visible" : "Hidden"}</button></td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                <button type="button" className="btn out sm" disabled={busy || i === 0} aria-label="Move up" onClick={() => op(l.id, "up")}>↑</button>{" "}
                <button type="button" className="btn out sm" disabled={busy || i === links.length - 1} aria-label="Move down" onClick={() => op(l.id, "down")}>↓</button>{" "}
                <button type="button" className="btn out sm" onClick={() => setEdit(l)}>Edit</button>{" "}
                <button type="button" className="btn-cx" disabled={busy} onClick={() => { if (confirm(`Remove “${l.title}” from Quick Links?`)) op(l.id, "delete"); }}>Remove</button>
              </td>
            </tr>
          ))}</tbody></table>
      ) : <div className="empty">No quick links yet. Add hyperlinks, documents or Google Forms; they appear on everyone&apos;s Home page.</div>}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit === "new" ? "Add quick link" : "Edit quick link"}>
        {edit ? <QuickLinkForm key={edit === "new" ? "new" : edit.id} link={edit === "new" ? undefined : edit} onDone={() => setEdit(null)} /> : null}
      </Modal>
    </div>
  );
}

type DocRow = { id: number; title: string; category: string; description: string | null; url: string; requiresAck: boolean; active: boolean; acks: number; updated: string };

function DocForm({ doc, categories, onDone }: { doc?: DocRow; categories: string[]; onDone: () => void }) {
  const [state, action, pending] = useFormAction<CState>(async (prev, fd) => {
    const r = await saveDocument(prev, fd);
    if (r?.ok) { toast(r.ok); onDone(); }
    return r;
  }, undefined);
  return (
    <form onSubmit={action}>
      {doc ? <input type="hidden" name="id" value={doc.id} /> : null}
      <div className="modal-b regf">
        <div><label htmlFor="d-t">Title <span className="req">*</span></label><input id="d-t" className="inp" name="title" defaultValue={doc?.title} required maxLength={120} autoFocus /></div>
        <div><label htmlFor="d-c">Category <span className="req">*</span></label>
          <input id="d-c" className="inp" name="category" list="doc-cats" defaultValue={doc?.category ?? "Policies"} required maxLength={40} />
          <datalist id="doc-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist></div>
        <div><label htmlFor="d-d">Short description</label><textarea id="d-d" className="inp" name="description" defaultValue={doc?.description ?? ""} maxLength={400} /></div>
        <div><label htmlFor="d-f">File {doc ? "(upload only to replace with a new version)" : <span className="req">*</span>}</label>
          <input id="d-f" className="inp" type="file" name="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.txt" required={!doc} />
          <div className="muted small" style={{ marginTop: 6 }}>PDF is best: it opens right in the browser. Up to 4 MB.{doc ? " A new version clears existing acknowledgements." : ""}</div></div>
        <label className="small" style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" name="requiresAck" defaultChecked={doc?.requiresAck} /> Employees must acknowledge they have read it</label>
        <div className={`err ${state?.error ? "show" : ""}`} role="alert">{state?.error}</div>
      </div>
      <div className="drawer-f"><button type="button" className="btn out" onClick={onDone}>Cancel</button><button className="btn pri" disabled={pending}>{pending ? <span className="spinner" /> : doc ? "Save" : "Publish"}</button></div>
    </form>
  );
}

export function DocumentsAdmin({ docs, headcount }: { docs: DocRow[]; headcount: number }) {
  const [edit, setEdit] = useState<DocRow | "new" | null>(null);
  const [busy, start] = useTransition();
  const cats = [...new Set(["Policies", "IT & Security", "Calendars", "Forms & templates", ...docs.map((d) => d.category)])];
  return (
    <div className="card">
      <div className="card-h"><h3>Documents &amp; policies</h3><span className="count">{docs.length}</span><button type="button" className="btn pri sm" style={{ marginLeft: "auto" }} onClick={() => setEdit("new")}>Publish document</button></div>
      <div className="scroll-x"><table className="grid"><thead><tr><th>Document</th><th>Category</th><th>Acknowledged</th><th>Updated</th><th /></tr></thead>
        <tbody>{docs.map((d) => (
          <tr key={d.id} style={{ opacity: d.active ? 1 : 0.55 }}>
            <td><a href={d.url} target="_blank" rel="noopener">{d.title}</a>{d.active ? null : <small> · archived</small>}</td>
            <td>{d.category}</td>
            <td>{d.requiresAck ? <span className={`pill ${d.acks >= headcount ? "Approved" : "Pending"}`}>{d.acks} / {headcount}</span> : <span className="muted">Not required</span>}</td>
            <td>{d.updated}</td>
            <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
              <button type="button" className="btn out sm" onClick={() => setEdit(d)}>Edit</button>{" "}
              <button type="button" className={d.active ? "btn-cx" : "btn out sm"} disabled={busy} onClick={() => start(async () => { const fd = new FormData(); fd.set("id", String(d.id)); await documentOp(fd); toast(d.active ? "Document archived" : "Document restored"); })}>{d.active ? "Archive" : "Restore"}</button>
            </td>
          </tr>
        ))}</tbody></table></div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit === "new" ? "Publish document" : "Edit document"}>
        {edit ? <DocForm key={edit === "new" ? "new" : edit.id} doc={edit === "new" ? undefined : edit} categories={cats} onDone={() => setEdit(null)} /> : null}
      </Modal>
    </div>
  );
}

export function AckButton({ id, title }: { id: number; title: string }) {
  const [busy, start] = useTransition();
  return (
    <button type="button" className="btn pri sm" disabled={busy} onClick={() => {
      if (!confirm(`Confirm that you have read and understood “${title}”?`)) return;
      start(async () => { const fd = new FormData(); fd.set("id", String(id)); const r = await acknowledgeDocument(fd); toast(r.error ?? r.ok ?? "Done", r.error ? "err" : "ok"); });
    }}>{busy ? "Saving…" : "I have read this"}</button>
  );
}
