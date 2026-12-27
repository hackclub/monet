// Adds the columns Monet's emails need to the Users table in Airtable. Safe to run again.
import { AirtableTable } from "../src/server/email/airtable";
import { installOutboundGuard } from "../src/server/outbound";

const { AIRTABLE_TOKEN, AIRTABLE_BASE_ID } = process.env;
if (!AIRTABLE_TOKEN || !AIRTABLE_BASE_ID) {
  console.error("AIRTABLE_TOKEN or AIRTABLE_BASE_ID is missing");
  process.exit(1);
}
installOutboundGuard();
const added = await new AirtableTable(AIRTABLE_TOKEN, AIRTABLE_BASE_ID).addColumns();
console.log(added.length > 0 ? `Added: ${added.join(", ")}` : "Every column is there already.");
