// Adds the tables and columns Monet needs to its Airtable base. Safe to run again.
import { getAirtable } from "../src/server/airtable/client";
import { syncedTables } from "../src/server/airtable/sync";
import { emailTables } from "../src/server/email/airtable";
import { installOutboundGuard } from "../src/server/outbound";

const airtable = getAirtable(process.env);
if (!airtable) {
  console.error("AIRTABLE_TOKEN or AIRTABLE_BASE_ID is missing");
  process.exit(1);
}
installOutboundGuard();
const added = await airtable.addMissing(
  { ...emailTables(false), ...syncedTables },
  Object.keys(syncedTables),
);
console.log(added.length > 0 ? `Added: ${added.join(", ")}` : "Everything is there already.");
