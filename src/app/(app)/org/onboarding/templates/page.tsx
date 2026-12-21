import Link from "next/link";
import { asc } from "drizzle-orm";
import { getDb, t } from "@/db";
import { OWNER } from "@/lib/exit-rules";
import { TASK_WHEN } from "@/lib/onboarding-rules";
import { OnbTemplateTools } from "@/components/onboarding/onb-ui";

export const metadata = { title: "Onboarding · Task templates" };

export default async function OnbTemplates({ searchParams }: { searchParams: Promise<{ when?: string }> }) {
  const sp = await searchParams;
  const db = await getDb();
  const all = await db.select().from(t.onboardingTaskTemplates).orderBy(asc(t.onboardingTaskTemplates.sort), asc(t.onboardingTaskTemplates.id));
  const rows = all.filter((r) => !sp.when || r.stage === sp.when);
  return (
    <>
      <div className="ta-head"><h2>Onboarding task templates</h2><div className="ta-head-r"><OnbTemplateTools /></div></div>
      <div className="onb-chips"><Link href="/org/onboarding/templates" className={!sp.when ? "on" : ""}>All ({all.length})</Link>
        {Object.entries(TASK_WHEN).map(([k, l]) => <Link key={k} href={`/org/onboarding/templates?when=${k}`} className={sp.when === k ? "on" : ""}>{l} ({all.filter((r) => r.stage === k).length})</Link>)}</div>
      <section className="card scroll-x">
        <table className="grid"><thead><tr><th>Task</th><th>Type</th><th>Owner</th><th>When</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><td style={{ whiteSpace: "normal", maxWidth: 380 }}><b style={{ fontWeight: 500 }}>{r.title}</b>{r.description ? <div className="muted small">{r.description}</div> : null}</td>
              <td>{r.kind === "document" ? "Document collection" : "General task"}</td><td>{r.owner === "employee" ? "New joiner" : OWNER[r.owner]}</td>
              <td>{r.stage === "joining_day" ? "Joining day" : `${r.days} day${r.days === 1 ? "" : "s"} ${r.stage === "before_joining" ? "before" : "after"} joining`}</td>
              <td>{r.active ? <span className="pill Approved">Active</span> : <span className="pill neutral">Inactive</span>}</td>
              <td><OnbTemplateTools row={{ id: r.id, title: r.title, description: r.description, owner: r.owner, stage: r.stage, days: r.days, kind: r.kind, active: !!r.active }} /></td></tr>
          ))}{!rows.length ? <tr><td colSpan={6} className="empty">No templates.</td></tr> : null}</tbody></table>
      </section>
    </>
  );
}
