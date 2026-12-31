import "server-only";
import { cache } from "react";
import { randomBytes } from "node:crypto";
import { backendJson } from "@/lib/backend";
import { deptMap, empMap, getCoreState, getLifecycleState, locMap } from "@/lib/api-store";
import { addDays, todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { audit } from "@/lib/audit";
import { hrIds, logActivity, notify } from "@/lib/notify";
import { readOnboardingSettings, type OnboardingSettings } from "@/lib/onboarding-rules";

export const getOnboardingSettings = cache(async (): Promise<OnboardingSettings> => {
  const { settings } = await getCoreState();
  return readOnboardingSettings(settings.onboarding);
});

export const newToken = () => randomBytes(24).toString("base64url");

export async function nextCode() {
  const { employees } = await getCoreState();
  const max = employees.reduce((m, e) => Math.max(m, Number(e.code.replace(/\D/g, "")) || 0), 0);
  return `ZOI-${String(max + 1).padStart(4, "0")}`;
}

export async function startOnboarding(employeeId: string, actor: { id: string; name: string }, preDocs: { name: string; fileId?: string; status: string }[] = []) {
  const have = preDocs.filter((d) => d.fileId && d.status !== "rejected");
  const preDoc = (title: string) => have.find((d) => title.toLowerCase().includes(d.name.split(/[\s(]/)[0].toLowerCase()));
  const [{ employees }, { onboardingTasks, onboardingTaskTemplates }] = await Promise.all([getCoreState(), getLifecycleState()]);
  const e = employees.find((x) => x.id === employeeId);
  if (!e || onboardingTasks.some((t) => t.employeeId === e.id)) return 0;
  const doj = e.dateOfJoining ?? todayIST();
  const today = todayIST();
  const tpl = onboardingTaskTemplates.filter((x) => x.active).sort((a, b) => a.sort - b.sort);
  const hasMgr = e.managerId && e.managerId !== e.id;

  for (const [i, x] of tpl.entries()) {
    const owner = x.owner === "manager" && !hasMgr ? "hr" : x.owner;
    const assigneeId = owner === "employee" ? e.id : owner === "manager" ? e.managerId : null;
    const raw = x.stage === "before_joining" ? addDays(doj, -x.days) : x.stage === "after_joining" ? addDays(doj, x.days) : doj;
    const due = raw < today ? today : raw;
    const pre = x.kind === "document" ? preDoc(x.title) : undefined;
    const task = await backendJson<{ externalId: string }>("POST", "/api/hrms/onboarding/tasks", {
      employeeId: e.id, title: x.title, description: x.description ?? undefined, owner, assigneeId, dueDate: due, kind: x.kind, sort: i,
    });
    if (pre) {
      await backendJson("PATCH", `/api/hrms/onboarding/tasks/${encodeURIComponent(task.externalId)}`, {
        status: "done", fileId: pre.fileId, note: "Collected during preboarding",
      });
      continue;
    }
    await backendJson("POST", "/api/hrms/inbox", {
      kind: "onboarding.task", title: `Onboarding: ${x.title}${owner === "employee" ? "" : ` · ${e.displayName}`}`,
      body: `${x.description ?? ""} Due ${fD(due)}.`.trim(),
      assigneeId, assigneeRole: assigneeId ? null : "hr", subjectId: e.id,
      link: owner === "employee" ? "/me/onboarding" : `/org/onboarding/joiners/${e.id}`,
      dedupeKey: `onbtask:${task.externalId}`,
    });
  }
  await logActivity(`onboarding:${e.id}`, actor, "Onboarding started", `${tpl.length} task(s) assigned · joining ${fD(doj)}`);
  await notify([e.managerId, ...(await hrIds())], { title: `${e.displayName} joins on ${fD(doj)}`, body: `${e.designation ?? "New joiner"}. Onboarding tasks have been assigned.`, link: `/org/onboarding/joiners/${e.id}`, ref: `onboarding:${e.id}` }, actor);
  return tpl.length;
}

export async function startDueJoiners() {
  const [{ employees }, s] = await Promise.all([getCoreState(), getOnboardingSettings()]);
  const today = todayIST();
  const due = employees.filter((e) => e.status === "onboarding" && e.dateOfJoining && e.dateOfJoining <= today);
  for (const e of due) {
    await backendJson("PATCH", `/api/hrms/employees/${encodeURIComponent(e.id)}`, { hrmsStatus: s.afterJoining });
    await logActivity(`onboarding:${e.id}`, null, "Joined", `Status is now ${s.afterJoining}.`);
    await audit({ actorId: null, actorLabel: "System" }, "UPDATE", "employee", e.id, `${e.displayName} joined; status ${s.afterJoining}`);
    await notify([e.id], { title: "Welcome to ZOInvest!", body: s.welcome, link: "/me/onboarding", ref: `onboarding:${e.id}` }, undefined, true);
  }
}

export async function onboardingTasksFor(employeeIds: string[]) {
  if (!employeeIds.length) return [];
  const set = new Set(employeeIds);
  const [{ onboardingTasks }, { employees }] = await Promise.all([getLifecycleState(), getCoreState()]);
  const em = empMap(employees);
  return onboardingTasks
    .filter((t) => set.has(t.employeeId))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.sort - b.sort)
    .map((task) => ({ task, assignee: task.assigneeId ? em.get(task.assigneeId)?.displayName ?? null : null }));
}

export async function listCandidates() {
  const [{ candidates }, { departments, locations, employees }] = await Promise.all([getLifecycleState(), getCoreState()]);
  const dm = deptMap(departments), lm = locMap(locations), em = empMap(employees);
  return candidates.map((c) => ({
    c,
    dept: c.departmentId ? dm.get(c.departmentId)?.name ?? null : null,
    loc: c.locationId ? lm.get(c.locationId)?.name ?? null : null,
    manager: c.managerId ? em.get(c.managerId)?.displayName ?? null : null,
  }));
}
export type CandidateRow = Awaited<ReturnType<typeof listCandidates>>[number];
