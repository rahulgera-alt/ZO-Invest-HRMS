import { timingSafeEqual } from "node:crypto";
import { parseCosecDaily, applyCosecRows } from "@/lib/cosec";
import { audit } from "@/lib/audit";

/**
 * Receives COSEC attendance from the office relay script (scripts/cosec-relay.ps1).
 * The COSEC server is on the office LAN, so it can't be called from the cloud; the relay pushes here instead.
 *
 *   POST /api/integrations/cosec
 *   Authorization: Bearer <COSEC_SYNC_SECRET>
 *   Content-Type: text/plain   body = raw attendance-daily response (pipe-delimited)
 */
export async function POST(req: Request) {
  const secret = process.env.COSEC_SYNC_SECRET || "";
  const given = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const ok = secret.length >= 24 && given.length === secret.length && timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const text = await req.text();
  if (text.length > 5_000_000) return Response.json({ error: "Payload too large" }, { status: 413 });
  let rows;
  try {
    rows = parseCosecDaily(text);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
  const stats = await applyCosecRows(rows);
  await audit({ actorId: null, actorLabel: "COSEC sync" }, "COSEC_SYNC", "attendance", null,
    `COSEC sync: ${stats.written} day(s) written, ${stats.skippedLocked} regularized day(s) kept${stats.unmatched.length ? `, unmatched: ${stats.unmatched.join(", ")}` : ""}`);
  return Response.json(stats);
}
