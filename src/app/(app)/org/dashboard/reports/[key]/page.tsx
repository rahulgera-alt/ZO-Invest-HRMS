import { notFound } from "next/navigation";
import { orgReports } from "@/lib/reports";
import { ReportView } from "@/components/reports/report-view";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const rep = orgReports().find((r) => r.key === key);
  return { title: rep ? `Report · ${rep.name}` : "Report" };
}

export default async function OrgReport({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const [{ key }, sp] = await Promise.all([params, searchParams]);
  const rep = orgReports().find((r) => r.key === key);
  if (!rep) notFound();
  return <ReportView rep={rep} sp={sp} base="/org/dashboard/reports" />;
}
