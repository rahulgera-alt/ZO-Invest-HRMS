import "server-only";
import { getDb, t } from "@/db";

type Actor = { actorId: number | null; actorLabel: string };

/** Append one line to the audit log. Every write in every module calls this. */
export async function audit(
  actor: Actor,
  action: string,
  entity: string,
  entityId: string | number | null,
  summary: string,
  changes?: Record<string, { from: unknown; to: unknown }>,
) {
  const db = await getDb();
  await db.insert(t.auditLog).values({
    actorId: actor.actorId,
    actorLabel: actor.actorLabel,
    action,
    entity,
    entityId: entityId == null ? null : String(entityId),
    summary,
    changes: changes && Object.keys(changes).length ? changes : null,
  });
}

/** Field-level diff for the audit log; ignores fields that did not change. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(after)) {
    const a = before[k] ?? null;
    const b = after[k] ?? null;
    if (String(a) !== String(b)) out[k] = { from: a, to: b };
  }
  return out;
}
