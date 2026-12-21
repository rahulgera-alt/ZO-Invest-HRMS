import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { hireLookups } from "@/lib/hire";
import { JobEditor } from "@/components/hire/hire-ui";

export const metadata = { title: "Hire · Edit job" };

export default async function EditJob({ params }: { params: Promise<{ id: string }> }) {
  await requirePeopleAdmin();
  const { id } = await params;
  const db = await getDb();
  const [j] = await db.select().from(t.jobs).where(eq(t.jobs.id, Number(id)));
  if (!j) notFound();
  const lk = await hireLookups();
  return (
    <>
      <div className="ta-head"><h2>Edit {j.title} <span className="muted">{j.code}</span></h2></div>
      <JobEditor lk={lk} value={{
        id: j.id, requisitionId: j.requisitionId, title: j.title, departmentId: j.departmentId, locationId: j.locationId, employmentType: j.employmentType, openings: j.openings,
        targetDate: j.targetDate ?? "", experience: j.experience ?? "", salaryRange: j.salaryRange ?? "", description: j.description, stages: j.stages, scorecard: j.scorecard,
        hiringManagerId: j.hiringManagerId, recruiterId: j.recruiterId, team: j.team, visibility: j.visibility, internal: !!j.internal,
      }} />
    </>
  );
}
