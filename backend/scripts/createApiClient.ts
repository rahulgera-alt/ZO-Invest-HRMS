/**
 * Generates (or rotates) OAuth credentials for an external app such as ZO Alum.
 *   npm run create:api-client -- "ZO Alum Portal"
 */
import { connectDatabase, disconnectDatabase } from "../config/database";
import { createApiClient } from "../services/oauthService";

async function main() {
  const name = process.argv[2]?.trim() || "ZO Alum Portal";
  const clientId = process.argv[3]?.trim();
  await connectDatabase();
  const created = await createApiClient({ name, clientId });
  console.log(`API client "${created.client.name}" saved. Store these credentials securely (shown once):`);
  console.log(`  KEKA_CLIENT_ID=${created.clientId}`);
  console.log(`  KEKA_CLIENT_SECRET=${created.clientSecret}`);
  console.log(`  KEKA_API_KEY=${created.apiKey}`);
  await disconnectDatabase();
}

main().catch((err) => {
  console.error("[create:api-client] Failed:", err);
  process.exit(1);
});
