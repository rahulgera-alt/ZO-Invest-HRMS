import { requirePeopleAdmin } from "@/lib/auth/current";

/** Time Attend is for HR / admins only; requirePeopleAdmin sends everyone else away. */
export default async function TimeLayout({ children }: { children: React.ReactNode }) {
  await requirePeopleAdmin();
  return <>{children}</>;
}
