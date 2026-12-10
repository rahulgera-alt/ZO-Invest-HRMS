import path from "node:path";
import * as schema from "./schema";
import type { NeonDatabase } from "drizzle-orm/neon-serverless";

/** Both drivers expose the same Drizzle query API; we type against Neon's. */
export type DB = NeonDatabase<typeof schema>;

export const LOCAL_DB_DIR = path.join(process.cwd(), ".data", "pglite");

export async function openDb(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    return drizzle({ client: new Pool({ connectionString: url }), schema });
  }
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_DB !== "true") {
    throw new Error("DATABASE_URL is not set. Connect a Postgres database (Neon) before running in production.");
  }
  const { mkdirSync } = await import("node:fs");
  mkdirSync(LOCAL_DB_DIR, { recursive: true });
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite(LOCAL_DB_DIR);
  return drizzle({ client, schema }) as unknown as DB;
}

/** Runs the SQL migrations in ./drizzle against whichever database openDb() picks. */
export async function migrateDb(db: DB) {
  const folder = path.join(process.cwd(), "drizzle");
  if (process.env.DATABASE_URL) {
    const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
    await migrate(db, { migrationsFolder: folder });
  } else {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await migrate(db as any, { migrationsFolder: folder });
  }
}
