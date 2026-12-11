import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { addDays, todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { range } from "@/lib/time-dash";
import { reportByKey } from "@/lib/reports";
import { DashFilters } from "@/components/time/dash-ui";

const PREVIEW = 100;

/** One report: pick the dates, preview the rows on screen, download the CSV. */
export default async function ReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePeopleAdmin();
  const [{ key }, sp] = await Promise.all([params, searchParams]);
  const rep = reportByKey(key);
  if (!rep) notFound();
  const today = todayIST();
  // Default: this month so far.
  const { from, to } = range(sp.from ?? `${today.slice(0, 8)}01`, sp.to ?? today, 366);
  const table = await rep.run(from, to);
  const dl = `/api/export/report?key=${rep.key}${rep.range ? `&from=${from}&to=${to}` : ""}`;
  const quick = [
    { label: "This month", from: `${today.slice(0, 8)}01`, to: today },
    { label: "Last 7 days", from: addDays(today, -6), to: today },
    { label: "Last 30 days", from: addDays(today, -29), to: today },
  ];
  return (
    <div className="ta">
      <div className="rp-h">
        <Link href={`/time/reports?cat=${encodeURIComponent(rep.category)}`} className="iconbtn" aria-label="Back to reports">←</Link>
        <div><h2>{rep.name}</h2><p>{rep.desc}</p></div>
      </div>
      <section className="card rp-gen">
        <h3>Generate new report</h3>
        <div className="rp-gen-row">
          {rep.range ? (
            <>
              <DashFilters from={from} to={to} showRange />
              <div className="rp-quick">{quick.map((x) => <Link key={x.label} href={`/time/reports/${rep.key}?from=${x.from}&to=${x.to}`} className={x.from === from && x.to === to ? "on" : ""}>{x.label}</Link>)}</div>
            </>
          ) : <span className="muted">As of today, {fD(today)}</span>}
          <a className="btn pri" href={dl}>Download report (.csv)</a>
        </div>
        <p className="muted" style={{ fontSize: 12, margin: "10px 0 0" }}>The CSV opens in Excel or Google Sheets. {table.rows.length} row{table.rows.length === 1 ? "" : "s"}{rep.range ? ` for ${fD(from)} – ${fD(to)}` : ""}.</p>
      </section>
      <section className="card">
        <div className="scroll-x">
          <table className="grid ta-table rp-t">
            <thead><tr>{table.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{table.rows.slice(0, PREVIEW).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c === "" ? <span className="muted">—</span> : c}</td>)}</tr>)}</tbody>
          </table>
          {!table.rows.length ? <div className="empty">Nothing to report for these dates.</div> : null}
          {table.rows.length > PREVIEW ? <div className="empty">Showing the first {PREVIEW} of {table.rows.length} rows. Download the CSV for all of them.</div> : null}
        </div>
      </section>
    </div>
  );
}
