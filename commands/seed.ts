// Fills an empty local database with invented people, so every page has something on it.
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { dayInNewYork } from "../src/lib/format";
import * as schema from "../src/server/db/schema";
import { seed } from "../src/server/sample/seed";

const url = process.env.DATABASE_URL ?? "";
const local = URL.canParse(url) && ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
if (!local) {
  console.error("Sample people only go into a database on this machine. Check DATABASE_URL.");
  process.exit(1);
}
const sql = postgres(url, { max: 1 });
try {
  await seed(drizzle(sql, { schema }), dayInNewYork(new Date()));
  console.log("Added the sample teams.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
