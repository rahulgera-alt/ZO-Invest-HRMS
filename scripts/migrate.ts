import "dotenv/config";
import { config } from "dotenv";
config({ path: ".env.local", override: false });
import { openDb, migrateDb } from "../src/db/open";

async function main() {
  const db = await openDb();
  await migrateDb(db);
  console.log(`Migrations applied (${process.env.DATABASE_URL ? "Neon" : "local PGlite"}).`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
