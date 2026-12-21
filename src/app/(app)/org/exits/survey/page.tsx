import Link from "next/link";
import { isNotNull } from "drizzle-orm";
import { t } from "@/db";
import { listExits } from "@/lib/exits";
import { SURVEY } from "@/lib/exit-rules";
import { fD } from "@/lib/fmt";
import { exitAdmin } from "../shared";

export const metadata = { title: "Exits · Exit survey" };

export default async function Survey() {
  await exitAdmin();
  const rows = await listExits(isNotNull(t.exits.surveyAt));
  const avg = (k: string) => { const v = rows.map((r) => Number(r.x.survey?.[k])).filter((n) => n > 0); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : "—"; };
  const top = (k: string) => { const m = new Map<string, number>(); for (const r of rows) { const a = r.x.survey?.[k]; if (a) m.set(a, (m.get(a) ?? 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  return (
    <>
      <div className="ta-head"><h2>Exit survey</h2><span className="muted">{rows.length} response{rows.length === 1 ? "" : "s"} · visible to HR only</span></div>
      <div className="ex-kpis">
        {SURVEY.filter((q) => q.kind === "rating").map((q) => <div key={q.key} className="card ex-kpi"><span>{q.q}</span><b>{avg(q.key)} <small className="muted" style={{ fontSize: 12 }}>/ 5</small></b></div>)}
      </div>
      <div className="cols g2">
        {SURVEY.filter((q) => q.kind === "choice").map((q) => (
          <section key={q.key} className="card"><div className="card-h"><h3>{q.q}</h3></div>
            <table className="grid"><tbody>{top(q.key).map(([a, n]) => <tr key={a}><td>{a}</td><td style={{ textAlign: "right" }}>{n}</td></tr>)}{!rows.length ? <tr><td className="empty">No answers yet.</td></tr> : null}</tbody></table></section>
        ))}
      </div>
      <section className="card scroll-x" style={{ marginTop: 16 }}>
        <div className="card-h"><h3>Responses</h3><a className="btn out sm" href="/api/export/report?key=exit-survey">Download (.csv)</a></div>
        <table className="grid"><thead><tr><th>Employee</th><th>Last day</th>{SURVEY.map((q) => <th key={q.key} style={{ whiteSpace: "normal", minWidth: 120 }}>{q.q}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.x.id}><td><Link href={`/org/exits/${r.x.id}`}>{r.name}</Link></td><td>{fD(r.x.lastWorkingDay)}</td>{SURVEY.map((q) => <td key={q.key} style={{ whiteSpace: "normal", maxWidth: 240 }}>{r.x.survey?.[q.key] || "—"}</td>)}</tr>)}
            {!rows.length ? <tr><td colSpan={SURVEY.length + 2} className="empty">No survey responses yet.</td></tr> : null}</tbody></table>
      </section>
    </>
  );
}
