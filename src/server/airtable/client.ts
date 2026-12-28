// The few things Monet does in Airtable. Every command that uses it waits a second between
// requests, so even two at once stay well under the 5 a second that the whole base shares.
import { z } from "zod";

const API = "https://api.airtable.com/v0";
/** Airtable takes at most 10 rows a request. */
const BATCH = 10;
const PAUSE = 1000;

export type Fields = Record<string, string | number | null>;
export type AirtableRow = { id: string; createdTime: string; fields: Record<string, unknown> };
export type Column = { name: string; description?: string; type: string; options?: object };

/** Never includes Airtable's answer, which can repeat what was sent. */
export class AirtableError extends Error {
  override name = "AirtableError";
}

const page = z.object({
  records: z.array(
    z.object({
      id: z.string(),
      createdTime: z.string(),
      fields: z.record(z.string(), z.unknown()),
    }),
  ),
  offset: z.string().optional(),
});
const schema = z.object({
  tables: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      primaryFieldId: z.string(),
      fields: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  ),
});

export class Airtable {
  private next = 0;
  constructor(
    private token: string,
    private base: string,
    private pause = PAUSE,
  ) {}

  private async request(path: string, method: string, body?: object) {
    const start = Math.max(Date.now(), this.next);
    this.next = start + this.pause;
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, start - Date.now())));
    const response = await fetch(`${API}/${path}`, {
      method,
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new AirtableError(`Airtable answered ${response.status}`);
    return response.json() as Promise<unknown>;
  }

  private async write(table: string, method: string, records: object[], more?: object) {
    for (let at = 0; at < records.length; at += BATCH)
      await this.request(`${this.base}/${table}`, method, {
        ...more,
        records: records.slice(at, at + BATCH),
      });
  }

  async list(table: string) {
    const rows: AirtableRow[] = [];
    let offset: string | undefined;
    do {
      const query = new URLSearchParams({ pageSize: "100", ...(offset && { offset }) });
      const found = page.parse(await this.request(`${this.base}/${table}?${query}`, "GET"));
      rows.push(...found.records);
      offset = found.offset;
    } while (offset);
    return rows;
  }

  // With typecast, Airtable adds a choice that someone removed instead of refusing the row.
  create = (table: string, rows: Fields[]) =>
    this.write(
      table,
      "POST",
      rows.map((fields) => ({ fields })),
      { typecast: true },
    );
  update = (table: string, rows: { id: string; fields: Fields }[]) =>
    this.write(table, "PATCH", rows, { typecast: true });

  /** Adds each row, or updates the one with the same value in this column. */
  upsert = (table: string, column: string, rows: Fields[]) =>
    this.write(
      table,
      "PATCH",
      rows.map((fields) => ({ fields })),
      { performUpsert: { fieldsToMergeOn: [column] } },
    );

  /**
   * Adds the tables and columns that are missing. Never removes one. Airtable cannot change which
   * column names a row, so a table in `firstColumn` that starts with another one is renamed, and a
   * new one takes its place.
   */
  async addMissing(wanted: Record<string, Column[]>, firstColumn: string[] = []) {
    const { tables } = schema.parse(await this.request(`meta/bases/${this.base}/tables`, "GET"));
    const added: string[] = [];
    for (const [name, fields] of Object.entries(wanted)) {
      let table = tables.find((one) => one.name === name);
      const first = table?.fields.find((field) => field.id === table?.primaryFieldId);
      if (table && firstColumn.includes(name) && first?.name !== fields[0]!.name) {
        const old = `${name} (old)`;
        // A name that is taken is refused, so an earlier old table is never written over.
        await this.request(`meta/bases/${this.base}/tables/${table.id}`, "PATCH", { name: old });
        added.push(`${old}, which can be deleted`);
        table = undefined;
      }
      if (!table) {
        await this.request(`meta/bases/${this.base}/tables`, "POST", { name, fields });
        added.push(name);
        continue;
      }
      const there = new Set(table.fields.map((field) => field.name));
      for (const field of fields.filter((one) => !there.has(one.name))) {
        await this.request(`meta/bases/${this.base}/tables/${table.id}/fields`, "POST", field);
        added.push(`${name}: ${field.name}`);
      }
    }
    return added;
  }
}

type Env = Record<string, string | undefined>;
/** Nothing without a token, which only the live site has. */
export const getAirtable = ({ AIRTABLE_TOKEN, AIRTABLE_BASE_ID }: Env) =>
  AIRTABLE_TOKEN && AIRTABLE_BASE_ID ? new Airtable(AIRTABLE_TOKEN, AIRTABLE_BASE_ID) : null;
