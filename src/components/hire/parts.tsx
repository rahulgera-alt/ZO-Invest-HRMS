import Link from "next/link";

const ART = {
  tower: <><ellipse cx="48" cy="97" rx="40" ry="5" fill="#eceef2" stroke="none" /><path d="M14 20 48 5l34 15M20 20h56M24 20v20h48V20M32 25h32v9H32zM28 40h40v7H28zM32 47l-8 48M64 47l8 48M30 60l38 30M66 60 28 90M10 95h76" /></>,
  box: <><ellipse cx="48" cy="94" rx="36" ry="5" fill="#eceef2" stroke="none" /><path d="M18 46v36l30 10 30-10V46M48 56v36M18 46l30 10 30-10-30-10zM18 46 8 34l30-10 10 12M78 46l10-12-30-10-10 12" /></>,
  star: <><path d="m44 28 8.500 18 19.500 2.500-14.500 13.500 4 19.500L44 71.500 26.500 81.500l4-19.500L16 48.500 35.500 46z" /><path d="M72 12v16M64 20h16M84 34v10M79 39h10" /></>,
  cal: <><ellipse cx="48" cy="92" rx="36" ry="5" fill="#eceef2" stroke="none" /><path d="M16 22h64v62H16zM16 38h64M30 14v14M66 14v14M28 50h8M44 50h8M60 50h8M28 64h8M44 64h8" /></>,
  search: <><path d="M8 16h80v62H8zM8 28h80M14 22h1M20 22h1M26 22h1" /><circle cx="48" cy="52" r="15" /><path d="m59 63 17 17" /></>,
};
export const Art = ({ name, size = 86 }: { name: keyof typeof ART; size?: number }) => (
  <svg viewBox="0 0 96 104" width={size} height={size * 1.08} fill="none" stroke="#c3c7d1" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden>{ART[name]}</svg>
);
export function HireEmpty({ art = "tower", title, sub, children }: { art?: keyof typeof ART; title: string; sub?: string; children?: React.ReactNode }) {
  return <div className="kj-empty"><Art name={art} /><b>{title}</b>{sub ? <p>{sub}</p> : null}{children ? <div className="kj-eb">{children}</div> : null}</div>;
}
/** Page heading with the one-line explanation Keka puts under it. */
export const Head = ({ title, sub, children }: { title: React.ReactNode; sub?: string; children?: React.ReactNode }) => (
  <div className="kq-head"><div><h2>{title}</h2>{sub ? <p>{sub}</p> : null}</div>{children ? <div className="kq-acts">{children}</div> : null}</div>
);
export type NavGroup = { title?: string; items: { href: string; label: string; on?: boolean }[] };
/** Keka's left-hand card menu. */
export const SideList = ({ groups, label, children }: { groups: NavGroup[]; label: string; children?: React.ReactNode }) => (
  <aside className="kq-side"><nav className="card" aria-label={label}>{groups.map((g, i) => <div key={g.title ?? i}>{g.title ? <h4>{g.title}</h4> : null}{g.items.map((x) => <Link key={x.href} href={x.href} className={x.on ? "on" : ""} aria-current={x.on ? "page" : undefined}>{x.label}</Link>)}</div>)}</nav>{children}</aside>
);
