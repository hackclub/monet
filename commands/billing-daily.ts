// The whole billing schedule for one day, in dry run. Run it every day. A second run changes nothing.
import { z } from "zod";

import { dayInNewYork } from "../src/lib/format";
import { runDaily } from "../src/server/jobs";
import { runJob } from "./job";

const problems: string[] = [];
const [flag, asked] = process.argv.slice(2);
if (flag) {
  const url = process.env.DATABASE_URL ?? "";
  const local = URL.canParse(url) && ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
  if (flag !== "--date" || !z.iso.date().safeParse(asked).success)
    problems.push("Usage: bun run billing:daily [--date YYYY-MM-DD]");
  else if (!local) problems.push("--date only works with a database on this machine");
}
await runJob("billing:daily", asked ?? dayInNewYork(new Date()), runDaily, problems);
