import { getAirtable, type Airtable, type Column } from "~/server/airtable/client";
import { emailColumns, PERSON, PretendTable, type PeopleTable, type Row } from "./index";

const TABLE = "Users";

export class AirtableTable implements PeopleTable {
  /** Stays off until cutover is approved. */
  live = false;
  constructor(private airtable: Airtable) {}
  save(rows: Row[]) {
    return this.airtable.upsert(TABLE, PERSON, rows);
  }
}

const time = {
  type: "dateTime",
  options: {
    timeZone: "America/New_York",
    dateFormat: { name: "iso" },
    timeFormat: { name: "24hour" },
  },
};
const text = { type: "singleLineText" };
export const emailTables = (live: boolean): Record<string, Column[]> => ({
  [TABLE]: [
    { name: PERSON, ...text },
    { name: "Email", ...text },
    ...emailColumns(live).map((name) => ({ name, ...(name.endsWith("At") ? time : text) })),
  ],
});

export function getPeopleTable(env: Record<string, string | undefined>): PeopleTable {
  const airtable = getAirtable(env);
  return airtable ? new AirtableTable(airtable) : new PretendTable();
}
