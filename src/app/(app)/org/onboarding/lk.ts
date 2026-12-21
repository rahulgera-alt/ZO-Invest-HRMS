import "server-only";
import { lookups } from "@/lib/people";
import type { Lookups } from "@/components/onboarding/onb-ui";

export async function onbLookups(): Promise<Lookups> {
  const lk = await lookups();
  return { departments: lk.departments.map((d) => ({ id: d.id, name: d.name })), locations: lk.locations.map((d) => ({ id: d.id, name: d.name })), managers: lk.managers };
}
