import "server-only";
import { cache } from "react";
import { getCoreState, getTimeLeaveState } from "@/lib/api-store";
import { addDays, DOW, dowOf, monthEnd, todayIST } from "@/lib/dates";
import { DEFAULT_POLICY, readPolicy, type ClockAccess, type Per, type PolicyConfig, type WorkRule } from "@/lib/policy-config";

export const allPolicies = cache(async () => {
  const { timePolicies } = await getTimeLeaveState();
  return [...timePolicies]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((r) => ({ id: r.id, name: r.name, description: r.description ?? "", isDefault: !!r.isDefault, config: readPolicy(r.config) }));
});

export const policyFor = cache(async (employeeId: string): Promise<PolicyConfig> => {
  const [{ employees }, all] = await Promise.all([getCoreState(), allPolicies()]);
  const e = employees.find((x) => x.id === employeeId);
  return (all.find((p) => p.id === e?.timePolicyId) ?? all.find((p) => p.isDefault))?.config ?? DEFAULT_POLICY;
});

export async function clockAccess(employeeId: string): Promise<ClockAccess> {
  const c = await policyFor(employeeId);
  if (c.web || (c.biometric && c.forgotCard)) return { mode: "web", comment: false, approval: false };
  const kinds = [...(c.wfh.allowed && c.wfh.clock ? ["wfh" as const] : []), ...(c.od.allowed && c.od.clock ? ["on_duty" as const] : [])];
  if (kinds.length) {
    const { attendanceRequests } = await getTimeLeaveState();
    const today = todayIST();
    const r = attendanceRequests.find((x) => x.employeeId === employeeId && kinds.includes(x.kind as "wfh" | "on_duty") && x.status === "approved" && x.fromDate <= today && x.toDate >= today);
    if (r) return { mode: "web", comment: false, approval: false };
  }
  return c.remote.allowed ? { mode: "remote", comment: c.remote.comment, approval: c.remote.approval } : null;
}

export function periodOf(d: string, per: Per): [string, string] {
  if (per === "week") { const mon = addDays(d, -((dowOf(d) + 6) % 7)); return [mon, addDays(mon, 6)]; }
  const y = d.slice(0, 4);
  if (per === "year") return [`${y}-01-01`, `${y}-12-31`];
  if (per === "month") return [`${d.slice(0, 7)}-01`, monthEnd(d.slice(0, 7))];
  const q0 = Math.floor((Number(d.slice(5, 7)) - 1) / 3) * 3 + 1, p2 = (n: number) => String(n).padStart(2, "0");
  return [`${y}-${p2(q0)}-01`, monthEnd(`${y}-${p2(q0 + 2)}`)];
}

type Prior = { fromDate: string; payload: Record<string, string | number> };
const inPeriod = (prior: Prior[], d: string, per: Per) => { const [a, b] = periodOf(d, per); return prior.filter((r) => r.fromDate >= a && r.fromDate <= b); };
const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function checkWork(r: WorkRule, what: string, q: { from: string; days: string[]; units: number; half: boolean; file: boolean }, prior: Prior[], isOff: (d: string) => boolean): { error: string } | { auto: boolean } {
  const no = (error: string) => ({ error });
  const today = todayIST();
  if (!r.allowed) return no(`${what} isn't allowed by your time tracking policy.`);
  if (q.half && !r.halfDay) return no(`Half-day ${what.toLowerCase()} isn't allowed by your policy.`);
  if (r.attachment && !q.file) return no("Your policy needs an attachment with this request.");
  if (q.from < today) {
    if (!r.past) return no(`Past-dated ${what.toLowerCase()} requests aren't allowed.`);
    if (r.pastLimit.on && q.from < addDays(today, -r.pastLimit.n)) return no(`Past-dated requests can go back at most ${s(r.pastLimit.n, "calendar day")}.`);
  } else if (r.notice.on) {
    if (q.from < addDays(today, r.notice.days)) return no(`Your policy needs ${s(r.notice.days, "calendar day")} prior notice.`);
    let w = 0;
    for (let d = today; d < q.from; d = addDays(d, 1)) if (!isOff(d)) w++;
    if (w < r.notice.workDays) return no(`Your policy needs notice of at least ${s(r.notice.workDays, "working day")}.`);
  }
  if (r.weekdays.on && q.days.some((d) => !r.weekdays.days.includes(dowOf(d)))) return no(`${what} can only be requested for ${r.weekdays.days.map((d) => DOW[d]).join(", ")}.`);
  if (r.maxTimes.on && inPeriod(prior, q.from, r.maxTimes.per).length + 1 > r.maxTimes.n) return no(`Limit reached: ${s(r.maxTimes.n, "request")} a ${r.maxTimes.per}.`);
  if (r.maxDays.on) {
    const used = inPeriod(prior, q.from, r.maxDays.per).reduce((a, x) => a + Number(x.payload.days ?? 1), 0);
    if (used + q.units > r.maxDays.n) return no(`Limit is ${s(r.maxDays.n, "day")} a ${r.maxDays.per}; you've already used or requested ${used}.`);
  }
  return { auto: r.approvalOver.on && inPeriod(prior, q.from, r.approvalOver.per).length + 1 <= r.approvalOver.n };
}

export function checkRegularize(c: PolicyConfig, date: string, prior: Prior[]): string | null {
  if (!c.reg.allowed) return "Regularization isn't allowed by your time tracking policy. Contact HR.";
  if (date < addDays(todayIST(), -c.reg.daysBack)) return `Days older than ${s(c.reg.daysBack, "day")} can only be changed by HR.`;
  if (c.reg.max.on && inPeriod(prior, date, c.reg.max.per).length + 1 > c.reg.max.n) return `Limit reached: ${s(c.reg.max.n, "regularization")} a ${c.reg.max.per}.`;
  return null;
}

export function checkPartial(c: PolicyConfig, date: string, when: string, minutes: number, prior: Prior[]): string | null {
  const ok = when === "early_leaving" ? c.partial.early : when === "mid_day" ? c.partial.mid : c.partial.late;
  if (!ok) return "This kind of partial day isn't allowed by your time tracking policy.";
  const l = c.partial.limit;
  if (!l.on) return null;
  const same = inPeriod(prior, date, l.per);
  if (l.by === "requests") return same.length + 1 > l.n ? `Limit reached: ${s(l.n, "partial day request")} a ${l.per}.` : null;
  const used = same.reduce((a, x) => a + Number(x.payload.minutes ?? 0), 0);
  return used + minutes > l.n ? `Limit is ${l.n} minutes a ${l.per}; you've already used or requested ${used}.` : null;
}

export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}
