import { sql } from "drizzle-orm";

import { db } from "~/server/db";

export const dynamic = "force-dynamic";
const TIMEOUT_MS = 3000;

/** Public, so it says only whether the app can reach its database. */
export async function GET() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      db.execute(sql`select 1`),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("The database took too long")), TIMEOUT_MS);
      }),
    ]);
    return new Response("ok");
  } catch {
    return new Response("unavailable", { status: 503 });
  } finally {
    clearTimeout(timer);
  }
}
