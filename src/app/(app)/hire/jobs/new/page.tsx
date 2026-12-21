import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { getHireSettings, hireLookups } from "@/lib/hire";
import { inr } from "@/lib/hire-rules";
import { fD } from "@/lib/fmt";
import { JobEditor } from "@/components/hire/hire-ui";

export const metadata = { title: "Hire · Create job" };

export default async function NewJob({ searchParams }: { searchParams: Promise<{ req?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const [s, lk] = await Promise.all([getHireSettings(), hireLookups()]);
  let r: t.Requisition | null = null;
  if (sp.req) {
    const db = await getDb();
    [r] = await db.select().from(t.requisitions).where(eq(t.requisitions.id, Number(sp.req)));
    if (!r || r.status !== "approved") redirect("/hire/jobs");
  }
  return (
    <>
      <div className="ta-head"><h2>{r ? `Start hiring: ${r.title}` : "Create job"}</h2></div>
      {r ? <div className="ex-banner" style={{ marginBottom: 12 }}><span>From requisition #{r.id}: {r.openings} opening{r.openings === 1 ? "" : "s"}, due {fD(r.dueDate)}{r.budgetMin || r.budgetMax ? `, budget ${inr(r.budgetMin) || "—"} – ${inr(r.budgetMax) || "—"}` : ""}.</span></div> : null}
      <JobEditor lk={lk} value={{
        id: null, requisitionId: r?.id ?? null, title: r?.title ?? "", departmentId: r?.departmentId ?? null, locationId: r?.locationId ?? lk.locations[0]?.id ?? null,
        employmentType: r?.employmentType ?? "full_time", openings: r?.openings ?? 1, targetDate: r?.dueDate ?? "", experience: "",
        salaryRange: r && (r.budgetMin || r.budgetMax) ? `${inr(r.budgetMin) || "—"} – ${inr(r.budgetMax) || "—"}` : "", description: "",
        stages: s.stages, scorecard: s.scorecard, hiringManagerId: r?.hiringManagerId ?? null, recruiterId: null, team: [], visibility: "offline", internal: true,
      }} />
    </>
  );
}
