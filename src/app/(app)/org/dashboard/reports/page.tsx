import Link from "next/link";
import { ORG_CATEGORIES, orgReports, type Category } from "@/lib/reports";

export const metadata = { title: "Org · Employee reports" };

export default async function OrgReports({ searchParams }: { searchParams: Promise<{ cat?: string; q?: string }> }) {
  const sp = await searchParams;
  const cat = ORG_CATEGORIES.find((c) => c === sp.cat) as Category | undefined;
  const q = (sp.q ?? "").trim().toLowerCase();
  const list = orgReports().filter((r) => (!cat || r.category === cat) && (!q || `${r.name} ${r.desc}`.toLowerCase().includes(q)));
  const groups = cat || q ? [{ title: cat ?? `Results for “${sp.q}”`, items: list }] : ORG_CATEGORIES.map((c) => ({ title: c, items: list.filter((r) => r.category === c) }));
  return (
    <div className="rp">
      <aside className="card rp-side">
        <div className="rp-side-h">Categories</div>
        <Link href="/org/dashboard/reports" className={!cat ? "on" : ""}>Reports Home</Link>
        <div className="rp-sep" />
        {ORG_CATEGORIES.map((c) => <Link key={c} href={`/org/dashboard/reports?cat=${encodeURIComponent(c)}`} className={cat === c ? "on" : ""}>{c}</Link>)}
      </aside>
      <div className="rp-main">
        <div className="rp-top">
          <h2>{cat ?? "Reports Home"}</h2>
          <form action="/org/dashboard/reports" className="rp-search">
            {cat ? <input type="hidden" name="cat" value={cat} /> : null}
            <input className="inp" type="search" name="q" defaultValue={sp.q ?? ""} placeholder="Search in all reports" aria-label="Search in all reports" />
          </form>
        </div>
        {groups.filter((g) => g.items.length).map((g) => (
          <section key={g.title} className="rp-group">
            {!cat ? <h3>{g.title}</h3> : null}
            <div className="rp-grid">{g.items.map((r) => <Link key={r.key} href={`/org/dashboard/reports/${r.key}`} className="card rp-card"><b>{r.name}</b><span>{r.desc}</span></Link>)}</div>
          </section>
        ))}
        {!list.length ? <div className="card empty">No reports match “{sp.q}”.</div> : null}
      </div>
    </div>
  );
}
