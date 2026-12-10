import "server-only";
import { openDb, type DB } from "./open";

/**
 * One database handle per server process.
 * - DATABASE_URL set (Neon on Vercel) → Postgres over Neon's serverless driver.
 * - Not set (local dev)               → PGlite, a real Postgres compiled to WASM, stored in ./.data/pglite.
 */
const g = globalThis as unknown as { __hrmsDb?: Promise<DB> };

export function getDb(): Promise<DB> {
  if (!g.__hrmsDb) g.__hrmsDb = openDb();
  return g.__hrmsDb;
}

export * as t from "./schema";
