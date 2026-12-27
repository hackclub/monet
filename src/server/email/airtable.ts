import { z } from "zod";

import { emailColumns, PERSON, PretendTable, type PeopleTable, type Row } from "./index";

const API = "https://api.airtable.com/v0";
const TABLE = "Users";
/** Airtable takes at most 10 rows a request, and 5 requests a second for the whole base. */
const BATCH = 10;
const PAUSE = 250;

/** Never includes Airtable's answer, which can repeat what was sent. */
export class AirtableError extends Error {
  override name = "AirtableError";
}

export class AirtableTable implements PeopleTable {
  /** Stays off until cutover is approved. */
  live = false;
  constructor(
    private token: string,
    private base: string,
    private pause = PAUSE,
  ) {}

  private async request(path: string, method: string, body?: object) {
    const response = await fetch(`${API}/${path}`, {
      method,
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new AirtableError(`Airtable answered ${response.status}`);
    return response.json() as Promise<unknown>;
  }

  async save(rows: Row[]) {
    for (let at = 0; at < rows.length; at += BATCH) {
      if (at > 0) await new Promise((resolve) => setTimeout(resolve, this.pause));
      await this.request(`${this.base}/${TABLE}`, "PATCH", {
        performUpsert: { fieldsToMergeOn: [PERSON] },
        records: rows.slice(at, at + BATCH).map((fields) => ({ fields })),
      });
    }
  }

  /** Adds the columns that are missing. Never changes or removes one. */
  async addColumns() {
    const { tables } = z
      .object({
        tables: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            fields: z.array(z.object({ name: z.string() })),
          }),
        ),
      })
      .parse(await this.request(`meta/bases/${this.base}/tables`, "GET"));
    const table = tables.find(({ name }) => name === TABLE);
    if (!table) throw new AirtableError(`The base has no ${TABLE} table`);
    const there = new Set(table.fields.map(({ name }) => name));
    const missing = emailColumns(this.live).filter((name) => !there.has(name));
    for (const name of missing) {
      const time = {
        type: "dateTime",
        options: {
          timeZone: "America/New_York",
          dateFormat: { name: "iso" },
          timeFormat: { name: "24hour" },
        },
      };
      await this.request(`meta/bases/${this.base}/tables/${table.id}/fields`, "POST", {
        name,
        ...(name.endsWith("At") ? time : { type: "singleLineText" }),
      });
      await new Promise((resolve) => setTimeout(resolve, this.pause));
    }
    return missing;
  }
}

type Env = Record<string, string | undefined>;
export const getPeopleTable = ({ AIRTABLE_TOKEN, AIRTABLE_BASE_ID }: Env): PeopleTable =>
  AIRTABLE_TOKEN && AIRTABLE_BASE_ID
    ? new AirtableTable(AIRTABLE_TOKEN, AIRTABLE_BASE_ID)
    : new PretendTable();
