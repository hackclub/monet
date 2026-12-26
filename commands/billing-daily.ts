// The whole billing schedule for one day, in dry run. Run it every day. A second run changes nothing.
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { z } from "zod";

import { dayInNewYork } from "../src/lib/format";
import { runDailyBilling } from "../src/server/actions/daily";
import * as schema from "../src/server/db/schema";
import { isolationProblems } from "../src/server/isolation";

const problems = isolationProblems(process.env);
const url = process.env.DATABASE_URL ?? "";
if (!URL.canParse(url)) problems.push("DATABASE_URL is missing");
const [flag, asked] = process.argv.slice(2);
if (flag) {
  const local = URL.canParse(url) && ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
  if (flag !== "--date" || !z.iso.date().safeParse(asked).success)
    problems.push("Usage: bun run billing:daily [--date YYYY-MM-DD]");
  else if (!local) problems.push("--date only works with a database on this machine");
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
const today = asked ?? dayInNewYork(new Date());
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const done = await runDailyBilling(drizzle(sql, { schema }), today);
  console.log(JSON.stringify({ job: "billing:daily", today, dryRun: true, ...done }));
} catch (error) {
  console.error("Monet could not run the daily billing. Nothing was changed.", error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
