import Link from "next/link";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { hireReports } from "@/lib/reports";

export const metadata = { title: "Hire · Reports" };

export default async function HireReports() {
  await requirePeopleAdmin();
  return (
    <>
      <div className="ta-head"><h2>Hiring reports</h2><div className="ta-head-r"><Link className="btn out" href="/org/dashboard/reports">All Org reports</Link></div></div>
      <div className="rp-grid">{hireReports().map((r) => <Link key={r.key} href={`/hire/reports/${r.key}`} className="card rp-card"><b>{r.name}</b><span>{r.desc}</span></Link>)}</div>
    </>
  );
}
