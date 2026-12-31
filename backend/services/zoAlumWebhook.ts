import { env } from "../config/env";
import { AuditLog } from "../models/AuditLog";

/**
 * Optional Tier 3 outbound webhook to ZO Alum (Section 4, Option A — thin reference).
 * No-ops safely unless both ZO_ALUM_WEBHOOK_URL and KEKA_WEBHOOK_SECRET are configured.
 */
export async function notifyZoAlumExit(params: { employeeId: string; employeeNumber: string }): Promise<boolean> {
  if (env.isTest || !env.zoAlumWebhookUrl || !env.kekaImport.webhookSecret) return false;
  try {
    const res = await fetch(env.zoAlumWebhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-keka-secret": env.kekaImport.webhookSecret,
      },
      body: JSON.stringify({
        employeeId: params.employeeId,
        employeeNumber: params.employeeNumber,
      }),
      signal: AbortSignal.timeout(5_000),
    });
    await AuditLog.create({
      actorType: "system",
      actorLabel: "zo-alum-webhook",
      action: res.ok ? "EXIT_WEBHOOK_SENT" : "EXIT_WEBHOOK_FAILED",
      entity: "employee",
      entityId: params.employeeId,
      summary: `ZO Alum exit webhook returned HTTP ${res.status} for ${params.employeeNumber}`,
    });
    return res.ok;
  } catch (err) {
    console.error("[zo-alum-webhook] Delivery failed:", err instanceof Error ? err.message : String(err));
    return false;
  }
}
