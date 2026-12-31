import "server-only";
import { backendJson } from "@/lib/backend";

type Actor = { actorId: string | null; actorLabel: string };

export async function audit(
  actor: Actor,
  action: string,
  entity: string,
  entityId: string | null,
  summary: string,
  changes?: Record<string, { from: unknown; to: unknown }>
) {
  await backendJson("POST", "/api/hrms/audit-logs", {
    actorId: actor.actorId,
    actorLabel: actor.actorLabel,
    action,
    entity,
    entityId: entityId == null ? null : String(entityId),
    summary,
    changes: changes && Object.keys(changes).length ? changes : null,
  });
}

export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(after)) {
    const a = before[k] ?? null;
    const b = after[k] ?? null;
    if (String(a) !== String(b)) out[k] = { from: a, to: b };
  }
  return out;
}
