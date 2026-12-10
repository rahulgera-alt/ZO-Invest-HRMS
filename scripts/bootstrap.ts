/**
 * Runs on every Vercel build (see "deploy:build" in package.json):
 *  1. applies database migrations;
 *  2. imports the Sheet snapshot ONLY if the database has no employees yet (first deploy),
 *     so later deploys never overwrite changes made in the app.
 */
import "dotenv/config";
import { execSync } from "node:child_process";
import { openDb, migrateDb } from "../src/db/open";
import * as t from "../src/db/schema";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set. Connect the Neon database to this Vercel project first.");
  const db = await openDb();
  await migrateDb(db);
  console.log("Migrations applied.");
  const rows = await db.select({ id: t.employees.id }).from(t.employees).limit(1);
  if (!rows.length) {
    console.log("Empty database: importing the Sheet snapshot (first deploy).");
    execSync("npm run import:sheet && npm run import:attendance", { stdio: "inherit" });
  } else {
    console.log("Employees already present: skipping the Sheet import.");
  }
  // Demo policies, quick links and a welcome post — each only when its table is still empty.
  execSync("npm run seed:content", { stdio: "inherit" });
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
