import { asc } from "drizzle-orm";
import { getDb, t } from "@/db";
import { OWNER } from "@/lib/exit-rules";
import { TemplateTools } from "@/components/exits/exit-ui";
import { exitAdmin } from "../shared";

export const metadata = { title: "Exits · Task templates" };

export default async function Templates() {
  await exitAdmin();
  const db = await getDb();
  const rows = await db.select().from(t.exitTaskTemplates).orderBy(asc(t.exitTaskTemplates.sort), asc(t.exitTaskTemplates.id));
  return (
    <>
      <div className="ta-head"><h2>Exit task templates</h2><div className="ta-head-r"><TemplateTools /></div></div>
      <p className="muted" style={{ marginTop: -6 }}>These tasks are assigned when an exit is accepted. The reviewer can untick any of them for one exit.</p>
      <section className="card scroll-x">
        <table className="grid"><thead><tr><th>Task</th><th>Owner</th><th>Due</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><td style={{ whiteSpace: "normal", maxWidth: 420 }}><b style={{ fontWeight: 500 }}>{r.title}</b>{r.description ? <div className="muted small">{r.description}</div> : null}</td>
              <td>{OWNER[r.owner]}</td><td>{r.daysBefore ? `${r.daysBefore} day${r.daysBefore === 1 ? "" : "s"} before the last day` : "On the last day"}</td>
              <td>{r.active ? <span className="pill Approved">Active</span> : <span className="pill neutral">Inactive</span>}</td>
              <td><TemplateTools row={{ id: r.id, title: r.title, description: r.description, owner: r.owner, daysBefore: r.daysBefore, active: !!r.active }} /></td></tr>
          ))}{!rows.length ? <tr><td colSpan={5} className="empty">No templates yet.</td></tr> : null}</tbody></table>
      </section>
    </>
  );
}
