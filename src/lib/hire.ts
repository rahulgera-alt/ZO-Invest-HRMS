import "server-only";
import { cache } from "react";
import { backendJson } from "@/lib/backend";
import { deptMap, empMap, getCoreState, getLifecycleState, locMap } from "@/lib/api-store";
import type * as T from "@/lib/types";
import type { Viewer } from "@/lib/auth/current";
import { getOnboardingSettings } from "@/lib/onboarding";
import { logActivity, notify } from "@/lib/notify";
import { ARCHIVED, HIRED, PREBOARDING, readHireSettings, type HireSettings } from "@/lib/hire-rules";

export const getHireSettings = cache(async (): Promise<HireSettings> => {
  const { settings } = await getCoreState();
  return readHireSettings(settings.hire);
});

export async function nextJobCode() {
  const [s, { jobs }] = await Promise.all([getHireSettings(), getLifecycleState()]);
  const max = jobs.reduce((m, j) => Math.max(m, Number(j.code.replace(/\D/g, "")) || 0), 0);
  return `${s.jobPrefix}-${String(max + 1).padStart(3, "0")}`;
}

export const isHireAdmin = (v: Viewer) => v.isPeopleAdmin;
export const onTeam = (v: Viewer, j: T.Job) => j.hiringManagerId === v.id || j.recruiterId === v.id || j.team.includes(v.id);
export const canSeeJob = (v: Viewer, j: T.Job) => isHireAdmin(v) || onTeam(v, j);

export async function canSeeApplication(v: Viewer, a: T.Application, j: T.Job) {
  if (canSeeJob(v, j)) return true;
  const { interviews } = await getLifecycleState();
  return interviews.some((i) => i.applicationId === a.id && i.interviewerIds.includes(v.id));
}

export async function listJobs(pred?: (j: T.Job) => boolean) {
  const [{ jobs, applications }, { departments, locations, employees }] = await Promise.all([getLifecycleState(), getCoreState()]);
  const dm = deptMap(departments), lm = locMap(locations), em = empMap(employees);
  const weekAgo = Date.now() - 7 * 86400000;
  return jobs
    .filter((j) => !pred || pred(j))
    .sort((a, b) => (b.priority - a.priority) || (b.createdAt.getTime() - a.createdAt.getTime()))
    .map((j) => {
      const mine = applications.filter((a) => a.jobId === j.id);
      const byStage: Record<string, number> = {};
      for (const a of mine) byStage[a.stage] = (byStage[a.stage] ?? 0) + 1;
      const total = mine.length;
      return {
        j,
        dept: j.departmentId ? dm.get(j.departmentId)?.name ?? null : null,
        loc: j.locationId ? lm.get(j.locationId)?.name ?? null : null,
        hm: j.hiringManagerId ? em.get(j.hiringManagerId)?.displayName ?? null : null,
        rec: j.recruiterId ? em.get(j.recruiterId)?.displayName ?? null : null,
        total,
        active: total - (byStage[ARCHIVED] ?? 0) - (byStage[HIRED] ?? 0),
        hired: byStage[HIRED] ?? 0,
        archived: byStage[ARCHIVED] ?? 0,
        fresh: mine.filter((a) => a.createdAt.getTime() > weekAgo).length,
        byStage,
      };
    });
}
export type JobRow = Awaited<ReturnType<typeof listJobs>>[number];

export async function listApplications(pred?: (a: T.Application) => boolean) {
  const [{ applications, jobs }, { employees }] = await Promise.all([getLifecycleState(), getCoreState()]);
  const jm = new Map(jobs.map((j) => [j.id, j]));
  const em = empMap(employees);
  return applications
    .filter((a) => !pred || pred(a))
    .sort((a, b) => b.stageAt.getTime() - a.stageAt.getTime())
    .map((a) => {
      const j = jm.get(a.jobId);
      return {
        a,
        job: j?.title ?? "",
        jobCode: j?.code ?? "",
        jobId: a.jobId,
        ref: a.referredById ? em.get(a.referredById)?.displayName ?? null : null,
      };
    });
}
export type AppRow = Awaited<ReturnType<typeof listApplications>>[number];

export async function duplicatesOf(a: { id?: string; email: string; phone?: string | null }) {
  const { applications, jobs } = await getLifecycleState();
  const jm = new Map(jobs.map((j) => [j.id, j]));
  const email = a.email.toLowerCase();
  const phone = (a.phone ?? "").replace(/\D/g, "").slice(-10);
  return applications
    .filter((x) => !a.id || x.id !== a.id)
    .filter((x) => x.email.toLowerCase() === email || (phone.length >= 10 && (x.phone ?? "").replace(/\D/g, "").slice(-10) === phone))
    .map((x) => ({ a: x, job: jm.get(x.jobId)?.title ?? "" }));
}

export async function handToPreboarding(a: T.Application, j: T.Job, actor: { id: string; name: string }) {
  if (a.candidateId) return a.candidateId;
  const [{ departments, locations }, s] = await Promise.all([getCoreState(), getOnboardingSettings()]);
  const dm = deptMap(departments), lm = locMap(locations);
  const c = await backendJson<{ externalId: string }>("POST", "/api/hrms/onboarding/candidates", {
    firstName: a.firstName, lastName: a.lastName, email: a.email.toLowerCase(), phone: a.phone ?? undefined, designation: j.title,
    department: j.departmentId ? dm.get(j.departmentId)?.name : undefined,
    location: j.locationId ? lm.get(j.locationId)?.name : undefined,
    managerId: j.hiringManagerId ?? undefined, employmentType: j.employmentType,
  });
  await backendJson("PATCH", `/api/hrms/onboarding/candidates/${encodeURIComponent(c.externalId)}`, {
    jobId: j.id, applicationId: a.id, docs: s.documents.map((d) => ({ ...d, status: "pending" })),
  });
  await backendJson("PATCH", `/api/hrms/hire/applications/${encodeURIComponent(a.id)}`, { stage: PREBOARDING, candidateId: c.externalId });
  await logActivity(`candidate:${c.externalId}`, actor, "Moved from Hire", `${j.code} · ${j.title}`);
  await logActivity(`application:${a.id}`, actor, "Moved to Preboarding", "Preboarding record created in Org > Onboarding");
  return c.externalId;
}

export async function markHiredFromCandidate(c: T.Candidate, actor: { id: string; name: string }) {
  if (!c.applicationId) return;
  await backendJson("PATCH", `/api/hrms/hire/applications/${encodeURIComponent(c.applicationId)}`, { stage: HIRED, hiredAt: new Date().toISOString() });
  await logActivity(`application:${c.applicationId}`, actor, "Hired", "Added as employee from preboarding");
  const { jobs, applications } = await getLifecycleState();
  const j = jobs.find((x) => x.id === (c.jobId ?? ""));
  if (!j) return;
  const n = applications.filter((a) => a.jobId === j.id && a.stage === HIRED).length;
  if (n >= j.openings && j.status === "open") {
    await backendJson("PATCH", `/api/hrms/hire/jobs/${encodeURIComponent(j.id)}`, { status: "filled" });
    if (j.requisitionId) await backendJson("PATCH", `/api/hrms/hire/requisitions/${encodeURIComponent(j.requisitionId)}`, { status: "filled" });
    await notify([j.hiringManagerId, j.recruiterId], { title: `${j.title} is filled`, body: `All ${j.openings} opening${j.openings === 1 ? "" : "s"} hired.`, link: `/hire/jobs/${j.id}`, ref: `job:${j.id}` }, actor);
  }
}

export async function archiveFromCandidate(c: T.Candidate, reason: string, actor: { id: string | null; name: string }) {
  if (!c.applicationId) return;
  await backendJson("PATCH", `/api/hrms/hire/applications/${encodeURIComponent(c.applicationId)}`, { stage: ARCHIVED, archiveReason: reason });
  await logActivity(`application:${c.applicationId}`, actor, "Archived", reason);
}

export async function hireLookups() {
  const { lookups } = await import("@/lib/people");
  const lk = await lookups();
  return { departments: lk.departments.map((d) => ({ id: d.id, name: d.name })), locations: lk.locations.map((d) => ({ id: d.id, name: d.name })), people: lk.managers };
}

export const daysSince = (d: Date) => Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
export const msNow = () => Date.now();
