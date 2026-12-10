import { requirePeopleAdmin } from "@/lib/auth/current";
import { lookups } from "@/lib/people";
import { createPerson } from "@/app/actions/people";
import { PersonForm } from "@/components/person-form";

export const metadata = { title: "Add employee" };

export default async function NewPersonPage() {
  await requirePeopleAdmin();
  const lk = await lookups();
  return (
    <>
      <div className="sec-title" style={{ marginTop: 0 }}>Add employee <small>Set their password on the profile after saving so they can sign in</small></div>
      <PersonForm
        action={createPerson}
        mode="create"
        values={{ role: "employee", status: "onboarding", employmentType: "full_time", locationId: lk.locations[0]?.id ?? null }}
        lookups={lk}
        cancelHref="/admin"
      />
    </>
  );
}
