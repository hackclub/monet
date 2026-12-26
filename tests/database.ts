// A throwaway database for one test file. Needs `docker compose up -d`.
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import type { Db } from "../src/server/db";
import { migrateDatabase } from "../src/server/db/migrate";
import * as schema from "../src/server/db/schema";

const URL_BASE = "postgresql://monet:local-development-only@127.0.0.1:5433";

export async function createDatabase(label: string) {
  const name = `monet_${label}_${process.pid}`;
  const admin = postgres(`${URL_BASE}/monet`, { max: 1 });
  await admin.unsafe(`CREATE DATABASE ${name}`);
  await migrateDatabase(`${URL_BASE}/${name}`);
  const sql = postgres(`${URL_BASE}/${name}`, { max: 10, onnotice: () => {} });
  const db: Db = drizzle(sql, { schema });
  return {
    db,
    /** Empties every table. The audit log refuses this, so its trigger is off while it runs. */
    truncate: () =>
      sql.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`truncate people, cycles, audit_log, outbox, settings cascade`;
      }),
    async drop() {
      await sql.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name}`);
      await admin.end();
    },
  };
}
