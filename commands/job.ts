// What both scheduled commands share: the settings they need, and one line of output.
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "../src/server/db/schema";
import { getPeopleTable } from "../src/server/email/airtable";
import { getHcb } from "../src/server/hcb";
import { isolationProblems } from "../src/server/isolation";
import type { runSync } from "../src/server/jobs";
import { installOutboundGuard } from "../src/server/outbound";
import { PretendSlack } from "../src/server/slack";

type Job = Parameters<typeof runSync>[0];

export async function runJob(
  name: string,
  today: string,
  work: (job: Job) => Promise<object>,
  problems: string[] = [],
) {
  const { DATABASE_URL: url = "", BETTER_AUTH_URL: origin = "", BETTER_AUTH_SECRET } = process.env;
  problems = [...isolationProblems(process.env), ...problems];
  if (!URL.canParse(url)) problems.push("DATABASE_URL is missing");
  if (!URL.canParse(origin)) problems.push("BETTER_AUTH_URL is missing");
  if (!BETTER_AUTH_SECRET) problems.push("BETTER_AUTH_SECRET is missing");
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  installOutboundGuard();
  // The sync holds one connection as a lock while it works on others.
  const sql = postgres(url, { max: 4, onnotice: () => {} });
  try {
    const db = drizzle(sql, { schema });
    const table = getPeopleTable(process.env);
    const done = await work({
      db,
      hcb: getHcb(db),
      slack: new PretendSlack(),
      table,
      origin,
      today,
    });
    console.log(JSON.stringify({ job: name, today, dryRun: true, ...done }));
  } catch (error) {
    console.error(`Monet could not finish ${name}. It is safe to run again.`, error);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}
