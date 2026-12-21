import { notFound } from "next/navigation";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { reportByKey } from "@/lib/reports";
import { ReportView } from "@/components/reports/report-view";

/** One report: pick the dates, preview the rows on screen, download the CSV. */
export default async function ReportPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePeopleAdmin();
  const [{ key }, sp] = await Promise.all([params, searchParams]);
  const rep = reportByKey(key);
  if (!rep) notFound();
  return <ReportView rep={rep} sp={sp} base="/time/reports" />;
}
