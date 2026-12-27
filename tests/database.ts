// A throwaway database for one test file. Needs `docker compose up -d`.
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import type { Db } from "../src/server/db";
import { migrateDatabase } from "../src/server/db/migrate";
import { saveLogin } from "../src/server/hcb/connections";
import { tokensFor } from "../src/server/hcb/pretend";
import * as schema from "../src/server/db/schema";

process.env.BETTER_AUTH_SECRET ??= "tests-only-tests-only-tests-only-0000";

const URL_BASE = "postgresql://monet:local-development-only@127.0.0.1:5433";

/** As if this person had connected their HCB account. */
export const signInToHcb = (db: Db, personId: string, onClearinghouse = false) =>
  saveLogin(db, {
    personId,
    hcbUserId: personId,
    onClearinghouse,
    tokens: tokensFor(personId),
  });

export async function createDatabase(label: string) {
  const name = `monet_${label}_${process.pid}`;
  const admin = postgres(`${URL_BASE}/monet`, { max: 1 });
  await admin.unsafe(`CREATE DATABASE ${name}`);
  // Nothing here has to survive a crash.
  await admin.unsafe(`ALTER DATABASE ${name} SET synchronous_commit = off`);
  await migrateDatabase(`${URL_BASE}/${name}`);
  const sql = postgres(`${URL_BASE}/${name}`, { max: 10, onnotice: () => {} });
  const db: Db = drizzle(sql, { schema });
  const tables = await sql<{ name: string }[]>`
    select tablename as name from pg_tables where schemaname = 'public'`;
  return {
    db,
    /**
     * Empties every table. The audit log refuses this, so its trigger is off while it runs. The
     * tables are tiny, and deleting from them is much faster than truncating.
     */
    truncate: () =>
      sql.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx.unsafe(tables.map(({ name: table }) => `delete from "${table}"`).join(";"));
      }),
    async drop() {
      await sql.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name}`);
      await admin.end();
    },
  };
}
