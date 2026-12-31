import "server-only";
import { getCoreState } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { getExitSettings } from "@/lib/exits";
import { lookups } from "@/lib/people";
import { InitiateExitButton } from "@/components/exits/exit-ui";

export async function exitAdmin() {
  return requirePeopleAdmin();
}

export async function Initiate() {
  const [s, core] = await Promise.all([getExitSettings(), getCoreState()]);
  const people = core.employees
    .filter((e) => e.status !== "exited")
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .map((e) => ({ id: e.id, name: e.displayName }));
  return <InitiateExitButton info={{ people, resignationReasons: s.resignationReasons, terminationReasons: s.terminationReasons }} />;
}

export async function filterOptions() {
  const lk = await lookups();
  return {
    depts: lk.departments.map((d) => ({ value: String(d.id), label: d.name })),
    locs: lk.locations.map((d) => ({ value: String(d.id), label: d.name })),
  };
}
