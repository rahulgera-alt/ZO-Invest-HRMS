import "server-only";
import { cache } from "react";
import { backendJson } from "@/lib/backend";
import { deptMap, empMap, getCoreState, getLifecycleState, locMap } from "@/lib/api-store";
import type * as T from "@/lib/types";
import { getHolidays, getSettings } from "@/lib/settings";
import { addDays, dowOf, todayIST } from "@/lib/dates";
import { readExitSettings, type ExitSettings } from "@/lib/exit-rules";
import { fD } from "@/lib/fmt";
import { audit } from "@/lib/audit";
import { hrIds, logActivity, notify } from "@/lib/notify";

export const getExitSettings = cache(async (): Promise<ExitSettings> => {
  const { settings } = await getCoreState();
  return readExitSettings(settings.exit ?? settings.exits);
});

export async function lastWorkingDay(noticeDate: string, days: number, s: ExitSettings) {
  const [att, hol] = await Promise.all([getSettings(), getHolidays()]);
  let d = days <= 0 ? noticeDate : addDays(noticeDate, s.countNoticeDay ? days - 1 : days);
  const off = (x: string) => att.weeklyOffs.includes(dowOf(x)) || hol.set.has(x);
  for (let i = 0; i < 31 && s.lwdOnOff !== "keep" && off(d); i++) d = addDays(d, s.lwdOnOff === "before" ? -1 : 1);
  return d;
}

export async function workingDaysAfter(d: string, n: number) {
  const [att, hol] = await Promise.all([getSettings(), getHolidays()]);
  let x = d, left = n;
  while (left > 0) { x = addDays(x, 1); if (!att.weeklyOffs.includes(dowOf(x)) && !hol.set.has(x)) left--; }
  return x;
}

export async function listExits(pred?: (x: T.Exit) => boolean) {
  const [{ exits }, { employees, departments, locations }] = await Promise.all([getLifecycleState(), getCoreState()]);
  const em = empMap(employees), dm = deptMap(departments), lm = locMap(locations);
  return exits
    .filter((x) => !pred || pred(x))
    .map((x) => {
      const e = em.get(x.employeeId);
      const mgr = e?.managerId ? em.get(e.managerId) : undefined;
      return {
        x,
        name: e?.displayName ?? "Former employee",
        code: e?.code ?? "",
        title: e?.designation ?? null,
        managerId: e?.managerId ?? null,
        manager: mgr?.displayName ?? null,
        deptId: e?.departmentId ?? null,
        dept: e?.departmentId ? dm.get(e.departmentId)?.name ?? null : null,
        locId: e?.locationId ?? null,
        loc: e?.locationId ? lm.get(e.locationId)?.name ?? null : null,
        doj: e?.dateOfJoining ?? null,
        by: x.requestedById ? em.get(x.requestedById)?.displayName ?? x.requestedById : null,
      };
    });
}
export type ExitRow = Awaited<ReturnType<typeof listExits>>[number];

export async function openExitFor(employeeId: string) {
  const { exits } = await getLifecycleState();
  return exits.find((x) => x.employeeId === employeeId && (x.status === "under_review" || x.status === "in_progress")) ?? null;
}

export async function latestExitFor(employeeId: string) {
  const { exits } = await getLifecycleState();
  return exits.find((x) => x.employeeId === employeeId) ?? null;
}

export async function tasksFor(exitIds: string[]) {
  if (!exitIds.length) return [];
  const set = new Set(exitIds);
  const [{ exitTasks }, { employees }] = await Promise.all([getLifecycleState(), getCoreState()]);
  const em = empMap(employees);
  return exitTasks
    .filter((t) => set.has(t.exitId))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.sort - b.sort)
    .map((task) => ({ task, assignee: task.assigneeId ? em.get(task.assigneeId)?.displayName ?? null : null }));
}

export async function closeExitInbox(exitId: string, _byId: string | null, note: string) {
  const { exitTasks } = await getLifecycleState();
  const keys = [
    `exitsurvey:${exitId}`,
    ...exitTasks.filter((x) => x.exitId === exitId).map((x) => `exittask:${x.id}`),
  ];
  for (const key of keys) {
    await backendJson("POST", "/api/hrms/inbox/close-key", { dedupeKey: key, status: "done", note });
  }
  await backendJson("POST", "/api/hrms/inbox/close-key", { dedupeKey: `exitreview:${exitId}:1`, status: "done", note });
  await backendJson("POST", "/api/hrms/inbox/close-key", { dedupeKey: `exitreview:${exitId}:2`, status: "done", note });
}

export async function closeDueExits() {
  const [{ exits }, { employees }] = await Promise.all([getLifecycleState(), getCoreState()]);
  const today = todayIST();
  const due = exits.filter((x) => x.status === "in_progress" && x.lastWorkingDay < today);
  for (const x of due) {
    await backendJson("PATCH", `/api/hrms/exits/${encodeURIComponent(x.id)}`, { status: "exited", closeNote: "Last working day passed" });
    const e = employees.find((emp) => emp.id === x.employeeId);
    await logActivity(`exit:${x.id}`, null, "Exited", `Last working day ${fD(x.lastWorkingDay)} has passed. HRMS access ended.`);
    await audit({ actorId: null, actorLabel: "System" }, "EXIT_COMPLETED", "employee", x.employeeId, `${e?.displayName ?? "Employee"} exited (last working day ${x.lastWorkingDay})`);
    const fnfBy = await workingDaysAfter(x.lastWorkingDay, 2);
    await notify([...(await hrIds()), e?.managerId], {
      title: `${e?.displayName ?? "Employee"} has exited`, body: `Last working day was ${fD(x.lastWorkingDay)}. Full and final settlement is due by ${fD(fnfBy)}.`, link: `/org/exits/${x.id}`, ref: `exit:${x.id}`,
    });
  }
}

export async function exitCounts(fromMonth: string) {
  const { exits } = await getLifecycleState();
  const ym = (d: Date | null) => (d ? d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7) : "");
  return exits
    .map((r) => ({ type: r.type, status: r.status, created: r.createdAt, reviewedAt: r.reviewedAt, closedAt: r.closedAt, month: ym(r.createdAt), endMonth: ym(r.reviewedAt ?? r.closedAt ?? r.createdAt) }))
    .filter((r) => r.month >= fromMonth);
}
