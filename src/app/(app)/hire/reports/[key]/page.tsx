import { notFound } from "next/navigation";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { hireReports } from "@/lib/reports";
import { ReportView } from "@/components/reports/report-view";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const rep = hireReports().find((r) => r.key === key);
  return { title: rep ? `Hire · ${rep.name}` : "Hire · Report" };
}

export default async function HireReport({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePeopleAdmin();
  const [{ key }, sp] = await Promise.all([params, searchParams]);
  const rep = hireReports().find((r) => r.key === key);
  if (!rep) notFound();
  return <ReportView rep={rep} sp={sp} base="/hire/reports" />;
}
