/**
 * One-time / repeatable idempotent import from Keka demo/prod into MongoDB hrms_* collections.
 * Reads KEKA_API_BASE_URL, KEKA_API_KEY, KEKA_CLIENT_ID, KEKA_CLIENT_SECRET from backend/.env.
 *   npm run import:keka
 */
import { connectDatabase, disconnectDatabase } from "../config/database";
import { importFromKeka } from "../services/kekaImporter";

async function main() {
  await connectDatabase();
  const summary = await importFromKeka();
  console.log("[import:keka] Completed:", JSON.stringify(summary, null, 2));
  await disconnectDatabase();
}

main().catch((err) => {
  console.error("[import:keka] Failed:", err);
  process.exit(1);
});
