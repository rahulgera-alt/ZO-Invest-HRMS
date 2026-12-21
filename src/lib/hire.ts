import "server-only";
import { cache } from "react";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import type { Viewer } from "@/lib/auth/current";
import { getOnboardingSettings, newToken } from "@/lib/onboarding";
import { logActivity, notify } from "@/lib/notify";
import { ARCHIVED, HIRED, PREBOARDING, readHireSettings, type HireSettings } from "@/lib/hire-rules";

export const getHireSettings = cache(async (): Promise<HireSettings> => {
  const db = await getDb();
  const [row] = await db.select().from(t.settings).where(eq(t.settings.key, "hire"));
  return readHireSettings(row?.value);
});

export async function nextJobCode() {
  const s = await getHireSettings();
  const db = await getDb();
  const [{ n }] = await db.select({ n: sql<number>`coalesce(max(nullif(regexp_replace(${t.jobs.code}, '\\D', '', 'g'), '')::int), 0)` }).from(t.jobs);
  return `${s.jobPrefix}-${String(Number(n) + 1).padStart(3, "0")}`;
}

/** HR and admins run Hire. Everyone else sees only jobs where they are on the hiring team. */
export const isHireAdmin = (v: Viewer) => v.isPeopleAdmin;
export const onTeam = (v: Viewer, j: t.Job) => j.hiringManagerId === v.id || j.recruiterId === v.id || j.team.includes(v.id);
export const canSeeJob = (v: Viewer, j: t.Job) => isHireAdmin(v) || onTeam(v, j);

/** May this person open an application? Hiring team, HR, or someone interviewing them. */
export async function canSeeApplication(v: Viewer, a: t.Application, j: t.Job) {
  if (canSeeJob(v, j)) return true;
  const db = await getDb();
  const ivs = await db.select({ ids: t.interviews.interviewerIds }).from(t.interviews).where(eq(t.interviews.applicationId, a.id));
  return ivs.some((i) => i.ids.includes(v.id));
}

const hm = alias(t.employees, "hm");
const rec = alias(t.employees, "rec");

export async function listJobs(where?: ReturnType<typeof eq>) {
  const db = await getDb();
  const rows = await db.select({ j: t.jobs, dept: t.departments.name, loc: t.locations.name, hm: hm.displayName, rec: rec.displayName }).from(t.jobs)
    .leftJoin(t.departments, eq(t.jobs.departmentId, t.departments.id)).leftJoin(t.locations, eq(t.jobs.locationId, t.locations.id))
    .leftJoin(hm, eq(t.jobs.hiringManagerId, hm.id)).leftJoin(rec, eq(t.jobs.recruiterId, rec.id))
    .where(where).orderBy(desc(t.jobs.priority), desc(t.jobs.createdAt));
  const counts = rows.length ? await db.select({ jobId: t.applications.jobId, stage: t.applications.stage, n: sql<number>`count(*)::int`, fresh: sql<number>`count(*) filter (where ${t.applications.createdAt} > now() - interval '7 days')::int` })
    .from(t.applications).where(inArray(t.applications.jobId, rows.map((r) => r.j.id))).groupBy(t.applications.jobId, t.applications.stage) : [];
  return rows.map((r) => {
    const mine = counts.filter((c) => c.jobId === r.j.id);
    const n = (st: string) => mine.filter((c) => c.stage === st).reduce((s, c) => s + Number(c.n), 0);
    const total = mine.reduce((s, c) => s + Number(c.n), 0);
    return { ...r, total, active: total - n(ARCHIVED) - n(HIRED), hired: n(HIRED), archived: n(ARCHIVED), fresh: mine.reduce((s, c) => s + Number(c.fresh), 0), byStage: Object.fromEntries(mine.map((c) => [c.stage, Number(c.n)])) as Record<string, number> };
  });
}
export type JobRow = Awaited<ReturnType<typeof listJobs>>[number];

export async function listApplications(where?: ReturnType<typeof and>) {
  const db = await getDb();
  return db.select({ a: t.applications, job: t.jobs.title, jobCode: t.jobs.code, jobId: t.jobs.id, ref: t.employees.displayName }).from(t.applications)
    .innerJoin(t.jobs, eq(t.applications.jobId, t.jobs.id)).leftJoin(t.employees, eq(t.applications.referredById, t.employees.id))
    .where(where).orderBy(desc(t.applications.stageAt));
}
export type AppRow = Awaited<ReturnType<typeof listApplications>>[number];

/** Same person applying twice: matched on email or phone across all jobs. */
export async function duplicatesOf(a: { id?: number; email: string; phone?: string | null }) {
  const db = await getDb();
  const phone = (a.phone ?? "").replace(/\D/g, "").slice(-10);
  return db.select({ a: t.applications, job: t.jobs.title }).from(t.applications).innerJoin(t.jobs, eq(t.applications.jobId, t.jobs.id))
    .where(and(
      a.id ? ne(t.applications.id, a.id) : undefined,
      phone.length >= 10
        ? sql`(lower(${t.applications.email}) = ${a.email.toLowerCase()} or right(regexp_replace(coalesce(${t.applications.phone}, ''), '\\D', '', 'g'), 10) = ${phone})`
        : sql`lower(${t.applications.email}) = ${a.email.toLowerCase()}`,
    ));
}

/**
 * Hand-off to Org > Onboarding > Preboarding (Keka: "Accepting an offer creates the preboarding record").
 * Creates the candidate record from the application and job, so nobody types the details twice.
 */
export async function handToPreboarding(a: t.Application, j: t.Job, actor: { id: number; name: string }) {
  const db = await getDb();
  if (a.candidateId) return a.candidateId;
  const s = await getOnboardingSettings();
  const [c] = await db.insert(t.candidates).values({
    firstName: a.firstName, lastName: a.lastName, email: a.email.toLowerCase(), phone: a.phone, designation: j.title,
    departmentId: j.departmentId, locationId: j.locationId, managerId: j.hiringManagerId, employmentType: j.employmentType,
    token: newToken(), ownerId: actor.id, jobId: j.id, applicationId: a.id,
    docs: s.documents.map((d) => ({ ...d, status: "pending" as const })),
  }).returning();
  await db.update(t.applications).set({ stage: PREBOARDING, stageAt: new Date(), candidateId: c.id }).where(eq(t.applications.id, a.id));
  await logActivity(`candidate:${c.id}`, actor, "Moved from Hire", `${j.code} · ${j.title}`);
  await logActivity(`application:${a.id}`, actor, "Moved to Preboarding", "Preboarding record created in Org > Onboarding");
  return c.id;
}

/** Preboarding → Hired ("Add as employee"): close the loop in Hire, and fill the job and requisition. */
export async function markHiredFromCandidate(c: t.Candidate, actor: { id: number; name: string }) {
  if (!c.applicationId) return;
  const db = await getDb();
  await db.update(t.applications).set({ stage: HIRED, stageAt: new Date(), hiredAt: new Date() }).where(eq(t.applications.id, c.applicationId));
  await logActivity(`application:${c.applicationId}`, actor, "Hired", "Added as employee from preboarding");
  const [j] = await db.select().from(t.jobs).where(eq(t.jobs.id, c.jobId ?? 0));
  if (!j) return;
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(t.applications).where(and(eq(t.applications.jobId, j.id), eq(t.applications.stage, HIRED)));
  if (Number(n) >= j.openings && j.status === "open") {
    await db.update(t.jobs).set({ status: "filled" }).where(eq(t.jobs.id, j.id));
    if (j.requisitionId) await db.update(t.requisitions).set({ status: "filled" }).where(eq(t.requisitions.id, j.requisitionId));
    await notify([j.hiringManagerId, j.recruiterId], { title: `${j.title} is filled`, body: `All ${j.openings} opening${j.openings === 1 ? "" : "s"} hired.`, link: `/hire/jobs/${j.id}`, ref: `job:${j.id}` }, actor);
  }
}

/** Offer declined or candidate archived in preboarding: archive the application with that reason. */
export async function archiveFromCandidate(c: t.Candidate, reason: string, actor: { id: number | null; name: string }) {
  if (!c.applicationId) return;
  const db = await getDb();
  await db.update(t.applications).set({ stage: ARCHIVED, stageAt: new Date(), archiveReason: reason }).where(eq(t.applications.id, c.applicationId));
  await logActivity(`application:${c.applicationId}`, actor, "Archived", reason);
}

/** Departments, locations and people for Hire forms. */
export async function hireLookups() {
  const { lookups } = await import("@/lib/people");
  const lk = await lookups();
  return { departments: lk.departments.map((d) => ({ id: d.id, name: d.name })), locations: lk.locations.map((d) => ({ id: d.id, name: d.name })), people: lk.managers };
}

/** Whole days between a moment and now. */
export const daysSince = (d: Date) => Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
export const msNow = () => Date.now();
