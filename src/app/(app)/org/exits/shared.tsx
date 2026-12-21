import "server-only";
import { asc, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { isPreviewing } from "@/lib/target";
import { redirect } from "next/navigation";
import { getExitSettings } from "@/lib/exits";
import { lookups } from "@/lib/people";
import { InitiateExitButton } from "@/components/exits/exit-ui";

/** HR only, and never while previewing someone. */
export async function exitAdmin() {
  const v = await requirePeopleAdmin();
  if (await isPreviewing(v)) redirect("/");
  return v;
}

export async function Initiate() {
  const db = await getDb();
  const [s, people] = await Promise.all([
    getExitSettings(),
    db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.displayName)),
  ]);
  return <InitiateExitButton info={{ people, resignationReasons: s.resignationReasons, terminationReasons: s.terminationReasons }} />;
}

export async function filterOptions() {
  const lk = await lookups();
  return {
    depts: lk.departments.map((d) => ({ value: String(d.id), label: d.name })),
    locs: lk.locations.map((d) => ({ value: String(d.id), label: d.name })),
  };
}
