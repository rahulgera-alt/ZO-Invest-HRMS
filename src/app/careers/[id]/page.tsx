import Link from "next/link";
import { notFound } from "next/navigation";
import { backendData } from "@/lib/backend";
import { EMP_TYPE } from "@/lib/hire-rules";
import { Toaster } from "@/components/toast";
import { CareerApplyForm } from "@/components/hire/hire-ui";

export const dynamic = "force-dynamic";

type PublicJob = {
  externalId: string; code: string; title: string; department?: string | null; location?: string | null;
  employmentType: keyof typeof EMP_TYPE; experience?: string | null; description: string;
};

async function job(id: string) {
  const jobs = await backendData<PublicJob[]>("/api/hrms/public/careers", { skipAuth: true }).catch(() => []);
  return jobs.find((j) => j.externalId === id) ?? null;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const j = await job((await params).id);
  return { title: { absolute: j ? `${j.title} · Careers · ZOInvest` : "Careers · ZOInvest" } };
}

export default async function CareerJob({ params }: { params: Promise<{ id: string }> }) {
  const j = await job((await params).id);
  if (!j) notFound();
  return (
    <div className="careers">
      <Link href="/careers" className="muted">← All open roles</Link>
      <header className="careers-h" style={{ marginTop: 10 }}><div className="logo">ZO</div><div><h1>{j.title}</h1><p className="muted">{[j.department, j.location, EMP_TYPE[j.employmentType] ?? j.employmentType, j.experience].filter(Boolean).join(" · ")}</p></div></header>
      <div className="careers-cols">
        <section className="card"><div className="hr-desc">{j.description || "Details coming soon."}</div></section>
        <section className="card"><h2 style={{ marginTop: 0 }}>Apply</h2><CareerApplyForm jobId={j.externalId} /></section>
      </div>
      <Toaster />
    </div>
  );
}
