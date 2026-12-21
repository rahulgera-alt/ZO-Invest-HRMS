import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { t } from "@/db";
import { listJobs } from "@/lib/hire";
import { EMP_TYPE } from "@/lib/hire-rules";
import { Toaster } from "@/components/toast";
import { CareerApplyForm } from "@/components/hire/hire-ui";

export const dynamic = "force-dynamic";

async function job(id: string) {
  const [j] = await listJobs(eq(t.jobs.id, Number(id) || 0));
  return j && j.j.status === "open" && j.j.visibility === "online" ? j : null;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const j = await job((await params).id);
  return { title: { absolute: j ? `${j.j.title} · Careers · ZOInvest` : "Careers · ZOInvest" } };
}

export default async function CareerJob({ params }: { params: Promise<{ id: string }> }) {
  const j = await job((await params).id);
  if (!j) notFound();
  return (
    <div className="careers">
      <Link href="/careers" className="muted">← All open roles</Link>
      <header className="careers-h" style={{ marginTop: 10 }}><div className="logo">ZO</div><div><h1>{j.j.title}</h1><p className="muted">{[j.dept, j.loc, EMP_TYPE[j.j.employmentType], j.j.experience].filter(Boolean).join(" · ")}</p></div></header>
      <div className="careers-cols">
        <section className="card"><div className="hr-desc">{j.j.description || "Details coming soon."}</div></section>
        <section className="card"><h2 style={{ marginTop: 0 }}>Apply</h2><CareerApplyForm jobId={j.j.id} /></section>
      </div>
      <Toaster />
    </div>
  );
}
