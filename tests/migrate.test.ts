import { afterAll, beforeAll, expect, test } from "bun:test";
import postgres from "postgres";

import { migrateDatabase } from "../src/server/db/migrate";

const URL_BASE = "postgresql://monet:local-development-only@127.0.0.1:5433";
const NAME = `monet_migrate_${process.pid}`;
const admin = postgres(`${URL_BASE}/monet`, { max: 1 });

beforeAll(async () => {
  await admin.unsafe(`CREATE DATABASE ${NAME}`);
});
afterAll(async () => {
  await admin.unsafe(`DROP DATABASE IF EXISTS ${NAME}`);
  await admin.end();
});

test("servers that start together run each migration once", async () => {
  await Promise.all(Array.from({ length: 4 }, () => migrateDatabase(`${URL_BASE}/${NAME}`)));
  const sql = postgres(`${URL_BASE}/${NAME}`, { max: 1 });
  const { entries } = (await Bun.file("drizzle/meta/_journal.json").json()) as {
    entries: unknown[];
  };
  const [row] = await sql`select count(*)::int as n from drizzle.__drizzle_migrations`;
  await sql.end();
  expect(row?.n).toBe(entries.length);
});
