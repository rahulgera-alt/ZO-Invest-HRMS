import Link from "next/link";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { hireReports } from "@/lib/reports";
import { SideList } from "@/components/hire/parts";

export const metadata = { title: "Hire · Reports" };

const CATS: Record<string, [string, (k: string) => boolean]> = {
  home: ["Reports Home", () => true],
  job: ["Job Perspective", (k) => ["hire-pipeline", "hire-requisitions", "hire-interviews", "hire-time-to-hire"].includes(k)],
  candidate: ["Candidate Perspective", (k) => ["hire-candidates", "hire-sources", "hire-archive-reasons", "hire-offers"].includes(k)],
};

export default async function HireReports({ searchParams }: { searchParams: Promise<{ cat?: string; q?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const cat = sp.cat && Object.hasOwn(CATS, sp.cat) ? sp.cat : "job";
  const q = (sp.q ?? "").trim().toLowerCase();
  const list = hireReports().filter((r) => CATS[cat][1](r.key) && (!q || `${r.name} ${r.desc}`.toLowerCase().includes(q)));
  return (
    <div className="kq-split">
      <SideList label="Report categories" groups={[{ title: "Categories", items: Object.entries(CATS).map(([k, [label]]) => ({ href: `/hire/reports?cat=${k}`, label, on: k === cat })) }]} />
      <div>
        <div className="kq-head"><div><h2>{CATS[cat][0]}</h2></div><form className="kq-rs" action="/hire/reports"><input type="hidden" name="cat" value={cat} /><input className="inp" type="search" name="q" defaultValue={sp.q} placeholder="Search in reports" aria-label="Search in reports" /></form></div>
        <div className="kq-reps">{list.map((r) => <Link key={r.key} href={`/hire/reports/${r.key}`} className="card"><b>{r.name} Report</b><span>{r.desc}</span></Link>)}</div>
        {!list.length ? <div className="card empty kq-none">No reports found</div> : null}
      </div>
    </div>
  );
}
