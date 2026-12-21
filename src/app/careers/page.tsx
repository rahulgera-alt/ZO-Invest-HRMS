import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { t } from "@/db";
import { listJobs } from "@/lib/hire";
import { EMP_TYPE } from "@/lib/hire-rules";

export const metadata = { title: { absolute: "Careers · ZOInvest" }, description: "Open roles at ZOInvest." };
export const dynamic = "force-dynamic";

/** Public career page: only jobs that are Open and Online. No sign-in. */
export default async function Careers() {
  const jobs = await listJobs(and(eq(t.jobs.status, "open"), eq(t.jobs.visibility, "online")));
  const depts = [...new Set(jobs.map((j) => j.dept ?? "Other"))];
  return (
    <div className="careers">
      <header className="careers-h"><div className="logo">ZO</div><div><h1>Careers at ZOInvest</h1><p className="muted">Join us. {jobs.length} open role{jobs.length === 1 ? "" : "s"}.</p></div></header>
      {depts.map((d) => (
        <section key={d} className="careers-g"><h2>{d}</h2>
          {jobs.filter((j) => (j.dept ?? "Other") === d).map((j) => (
            <Link key={j.j.id} href={`/careers/${j.j.id}`} className="card careers-job">
              <b>{j.j.title}</b><span className="muted">{[j.loc, EMP_TYPE[j.j.employmentType], j.j.experience].filter(Boolean).join(" · ")}</span><span className="careers-go">Apply →</span>
            </Link>
          ))}
        </section>
      ))}
      {!jobs.length ? <div className="card empty" style={{ padding: 32 }}>No open roles right now. Check back soon.</div> : null}
    </div>
  );
}
