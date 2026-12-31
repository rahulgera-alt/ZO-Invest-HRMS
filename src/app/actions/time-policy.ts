"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { backendJson } from "@/lib/backend";
import { getTimeLeaveState } from "@/lib/api-store";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { policyConfig } from "@/lib/policy-config";

type Res = { ok?: string; error?: string; id?: string };
const done = (ok: string, id?: string): Res => { revalidatePath("/", "layout"); return { ok, id }; };
const Save = z.object({ id: z.string().min(1).nullable(), name: z.string().trim().min(2, "Give the policy a name").max(80), description: z.string().trim().max(300), config: policyConfig });

export async function savePolicy(input: unknown): Promise<Res> {
  const v = await requirePeopleAdmin();
  const p = Save.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the policy settings." };
  const { id, name, description, config } = p.data;
  const { timePolicies } = await getTimeLeaveState();
  if (timePolicies.some((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== (id ?? ""))) return { error: "Another policy already has this name." };
  const row = await backendJson<{ externalId: string }>("PUT", "/api/hrms/time/policies", {
    externalId: id ?? undefined, name, description: description || undefined, config,
    isDefault: id ? Boolean(timePolicies.find((x) => x.id === id)?.isDefault) : false,
  });
  await audit({ actorId: v.id, actorLabel: v.name }, id ? "UPDATE" : "CREATE", "time_policy", row.externalId, `${id ? "Updated" : "Added"} time tracking policy ${name}`);
  return done(id ? "Policy saved." : `Added ${name}.`, row.externalId);
}

export async function deletePolicy(id: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const { timePolicies } = await getTimeLeaveState();
  const p = timePolicies.find((x) => x.id === id);
  if (!p) return { error: "This policy no longer exists." };
  if (p.isDefault) return { error: "The default policy can't be deleted." };
  await backendJson("DELETE", `/api/hrms/time/policies/${encodeURIComponent(p.id)}`);
  await audit({ actorId: v.id, actorLabel: v.name }, "DELETE", "time_policy", p.id, `Deleted ${p.name}`);
  return done(`Deleted ${p.name}.`);
}

export async function makeDefaultPolicy(id: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const { timePolicies } = await getTimeLeaveState();
  const p = timePolicies.find((x) => x.id === id);
  if (!p) return { error: "This policy no longer exists." };
  await backendJson("PUT", "/api/hrms/time/policies", { externalId: p.id, name: p.name, description: p.description ?? undefined, config: p.config, isDefault: true });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "time_policy", p.id, `Made ${p.name} default`);
  return done(`${p.name} is now the default.`);
}

export async function allocatePolicy(employeeIds: string[], policyId: string): Promise<Res> {
  const v = await requirePeopleAdmin();
  const { timePolicies } = await getTimeLeaveState();
  const p = timePolicies.find((x) => x.id === policyId);
  if (!p) return { error: "This policy no longer exists." };
  await backendJson("POST", "/api/hrms/time/policies/assign", { employeeIds, policyId });
  await audit({ actorId: v.id, actorLabel: v.name }, "UPDATE", "time_policy", policyId, `Assigned ${p.name} to ${employeeIds.length} employee(s)`);
  return done(`${p.name} applied to ${employeeIds.length} employee(s).`);
}
