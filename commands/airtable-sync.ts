// Copies teams, seats and bills to Airtable, and brings back edits. Run it every 5 minutes.
import { dayInNewYork } from "../src/lib/format";
import { getAirtable } from "../src/server/airtable/client";
import { syncAirtable } from "../src/server/airtable/sync";
import { runJob } from "./job";

const airtable = getAirtable(process.env);
await runJob(
  "airtable:sync",
  dayInNewYork(new Date()),
  ({ db, today }) => syncAirtable(db, airtable!, today),
  airtable ? [] : ["AIRTABLE_TOKEN or AIRTABLE_BASE_ID is missing"],
);
