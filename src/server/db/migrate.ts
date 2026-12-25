import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// Any fixed number works, as long as nothing else in this database uses it.
const LOCK = 6_663_801;

/** Brings the database up to date. If two servers start together, the second waits for the first. */
export async function migrateDatabase(url: string) {
  // The lock belongs to one connection, so the migrations must run on that same one.
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`select pg_advisory_lock(${LOCK})`;
    await migrate(drizzle(sql), { migrationsFolder: "drizzle" });
  } finally {
    // Closing the connection also releases the lock.
    await sql.end();
  }
}
