import Link from "next/link";
import { DashFilters } from "@/components/time/dash-filters";

/** Keka-style building blocks for the admin Time Attend dashboards (server components). */

export function StatTile({ label, value, color, names }: { label: string; value: number | string; color: string; names?: string[] }) {
  return (
    <div className="ta-tile" style={{ ["--c" as string]: color }}>
      <div className="ta-tile-l">{label}</div>
      <div className="ta-tile-v">{value}</div>
      {names && names.length ? (
        <details className="ta-names">
          <summary>View Employees</summary>
          <ul>{names.map((n) => <li key={n}>{n}</li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}

/** Big number card with the change against the previous equal period. */
export function KpiCard({ value, title, sub, change, goodWhenUp = true, active, icon }: {
  value: string; title: string; sub: string; change: number | null; goodWhenUp?: boolean; active?: boolean; icon: React.ReactNode;
}) {
  const up = (change ?? 0) >= 0;
  const good = change === null || change === 0 ? null : up === goodWhenUp;
  return (
    <div className={`ta-kpi ${active ? "on" : ""}`}>
      <div className="ta-kpi-top">
        <div className="ta-kpi-v">{value}</div>
        {change !== null ? (
          <div className={`ta-chg ${good === null ? "" : good ? "good" : "bad"}`} data-tip="Change against the previous period of the same length">
            <span className="ta-chg-i">{up ? "↗" : "↘"}</span>{Math.abs(change).toFixed(2)}%
          </div>
        ) : null}
      </div>
      <div className="ta-kpi-t"><span className="ta-kpi-ic">{icon}</span>{title}</div>
      <div className="ta-kpi-s">{sub}</div>
    </div>
  );
}

export function pctChange(now: number, before: number) {
  if (!before) return now ? 100 : 0;
  return ((now - before) / before) * 100;
}

/** Stacked bar chart; in "pct" mode each bar is scaled to the total headcount. */
export function StackedBars({ title, rows, series, total, unit, toggleHref, yLabel }: {
  title: string;
  rows: { label: string; tip: string; parts: number[] }[];
  series: { name: string; color: string }[];
  total: number;
  unit: "count" | "pct";
  toggleHref?: (u: "count" | "pct") => string;
  yLabel: string;
}) {
  const W = 960, H = 260, padL = 46, padB = 30, padT = 14;
  const val = (v: number) => (unit === "pct" ? (total ? (v / total) * 100 : 0) : v);
  const maxRaw = Math.max(1, ...rows.map((r) => val(r.parts.reduce((s, x) => s + x, 0))));
  const step = unit === "pct" ? 25 : Math.max(1, Math.ceil(maxRaw / 4));
  const top = unit === "pct" ? 100 : step * 4;
  const cw = (W - padL) / Math.max(1, rows.length), bw = Math.min(48, cw * 0.5);
  const y = (v: number) => H - padB - (v / top) * (H - padB - padT);
  return (
    <section className="card ta-chart">
      <div className="card-h"><h3>{title}</h3>
        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>
          {toggleHref ? (
            <div className="ta-unit">
              <Link href={toggleHref("count")} className={unit === "count" ? "on" : ""} scroll={false}>Employee Count</Link>
              <Link href={toggleHref("pct")} className={unit === "pct" ? "on" : ""} scroll={false}>Employee Percentage</Link>
            </div>
          ) : null}
        </div>
      </div>
      <div className="chart"><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={title}>
        <text x={12} y={(H - padB) / 2} transform={`rotate(-90 12 ${(H - padB) / 2})`} textAnchor="middle" fontSize="11" fill="var(--faint)">{yLabel}</text>
        {Array.from({ length: 5 }, (_, i) => (
          <g key={i}><line x1={padL} x2={W} y1={y(i * step)} y2={y(i * step)} stroke="var(--line)" strokeDasharray={i ? "3 4" : undefined} />
            <text x={padL - 8} y={y(i * step) + 4} textAnchor="end" fontSize="11" fill="var(--faint)">{i * step}{unit === "pct" ? "%" : ""}</text></g>
        ))}
        {rows.map((r, i) => {
          const cx = padL + cw * i + cw / 2;
          let acc = 0;
          return (
            <g key={r.label + i} className="bar"><title>{r.tip}</title>
              <rect x={cx - cw / 2} y={padT} width={cw} height={H - padB - padT} fill="transparent" />
              {r.parts.map((p, j) => {
                if (!p) return null;
                const y0 = y(val(acc)), y1 = y(val(acc + p));
                acc += p;
                return <rect key={j} x={cx - bw / 2} y={y1} width={bw} height={Math.max(1, y0 - y1)} fill={series[j].color} />;
              })}
              <text x={cx} y={H - 10} textAnchor="middle" fontSize="11.5" fill="var(--muted)">{r.label}</text>
            </g>
          );
        })}
      </svg></div>
    </section>
  );
}

/** Section header row with the department/location filters or a date range on the right. */
export function DashHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="ta-head"><h2>{title}</h2><div className="ta-head-r">{children}</div></div>;
}

export { DashFilters };

export const Ico = {
  user: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>,
  clock: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  warn: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17v.3" /></svg>,
};
