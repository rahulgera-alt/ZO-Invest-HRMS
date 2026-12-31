import Link from "next/link";
import { backendData } from "@/lib/backend";
import { EMP_TYPE } from "@/lib/hire-rules";

export const metadata = { title: { absolute: "Careers · ZOInvest" }, description: "Open roles at ZOInvest." };
export const dynamic = "force-dynamic";

type PublicJob = {
  externalId: string; code: string; title: string; department?: string | null; location?: string | null;
  employmentType: keyof typeof EMP_TYPE; experience?: string | null; description: string;
};

export default async function Careers() {
  const jobs = await backendData<PublicJob[]>("/api/hrms/public/careers", { skipAuth: true }).catch(() => []);
  const depts = [...new Set(jobs.map((j) => j.department ?? "Other"))];
  return (
    <div className="careers">
      <header className="careers-h"><div className="logo">ZO</div><div><h1>Careers at ZOInvest</h1><p className="muted">Join us. {jobs.length} open role{jobs.length === 1 ? "" : "s"}.</p></div></header>
      {depts.map((d) => (
        <section key={d} className="careers-g"><h2>{d}</h2>
          {jobs.filter((j) => (j.department ?? "Other") === d).map((j) => (
            <Link key={j.externalId} href={`/careers/${j.externalId}`} className="card careers-job">
              <b>{j.title}</b><span className="muted">{[j.location, EMP_TYPE[j.employmentType] ?? j.employmentType, j.experience].filter(Boolean).join(" · ")}</span><span className="careers-go">Apply →</span>
            </Link>
          ))}
        </section>
      ))}
      {!jobs.length ? <div className="card empty" style={{ padding: 32 }}>No open roles right now. Check back soon.</div> : null}
    </div>
  );
}
