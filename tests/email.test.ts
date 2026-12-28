import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { eq } from "drizzle-orm";

import { enqueue } from "../src/server/actions/core";
import type { Db } from "../src/server/db";
import { outbox, people, user } from "../src/server/db/schema";
import { deliverEmails, PretendTable } from "../src/server/email";
import { Airtable } from "../src/server/airtable/client";
import { AirtableTable, getPeopleTable } from "../src/server/email/airtable";
import { createDatabase } from "./database";

let database: Awaited<ReturnType<typeof createDatabase>>;
let db: Db;
let robin: string;
beforeAll(async () => {
  database = await createDatabase("email");
  db = database.db;
});
afterAll(() => database?.drop());
beforeEach(async () => {
  await database.truncate();
  robin = await person("robin");
});

async function person(name: string, signedIn = true) {
  const [row] = await db
    .insert(people)
    .values({ name, hcaId: signedIn ? `ident!${name}` : null })
    .returning();
  if (signedIn)
    await db
      .insert(user)
      .values({ id: name, name, email: `${name}@example.org`, personId: row!.id });
  return row!.id;
}
const tell = (to: string, notice: string, code = "CM-A", cents = 800) =>
  db.transaction((tx) =>
    enqueue(tx, {
      channel: "slack",
      key: `${notice}:${to}:${code}`,
      payload: { to, notice, code, cents },
    }),
  );
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const emails = () => db.select().from(outbox).where(eq(outbox.channel, "email"));

test("messages about money are also emailed, and others are not", async () => {
  for (const notice of ["bill", "renewal", "charge_failed", "final_notice", "suspended"])
    await tell(robin, notice);
  await tell(robin, "seat_request");
  await tell(robin, "bill");
  expect(await emails()).toHaveLength(5);
  expect(await db.$count(outbox, eq(outbox.channel, "slack"))).toBe(6);
});

test("the dry run uses columns Email Tools ignores, and never counts as sent", async () => {
  await tell(robin, "bill");
  await tell(robin, "suspended", "CM-B", 4000);
  const table = new PretendTable();
  expect(await deliverEmails(db, table)).toEqual({ emails: 2, noEmail: 0 });
  expect(await deliverEmails(db, table)).toEqual({ emails: 0, noEmail: 0 });
  expect(table.rows).toEqual([
    {
      "Hack Club Auth ID": "ident!robin",
      Email: "robin@example.org",
      "Dry run - monetBillAt": expect.any(String),
      "Dry run - monetBillAmount": "$8.00",
      "Dry run - monetBillCode": "CM-A",
      "Dry run - monetSuspendedAt": expect.any(String),
      "Dry run - monetSuspendedAmount": "$40.00",
      "Dry run - monetSuspendedCode": "CM-B",
    },
  ]);
  expect((await emails()).every((row) => row.handledAt && !row.sentAt)).toBe(true);
});

test("live email never sends what was written during the dry run", async () => {
  await tell(robin, "bill");
  const table = Object.assign(new PretendTable(), { live: true });
  await deliverEmails(db, table);
  expect(table.rows).toEqual([]);
});

test("bills that wait together become one email, and the next one leaves time to copy", async () => {
  await tell(robin, "bill", "CM-A");
  await tell(robin, "bill", "CM-B", 4000);
  const table = new PretendTable();
  await deliverEmails(db, table);
  expect(table.rows).toMatchObject([
    { "Dry run - monetBillAmount": "$48.00", "Dry run - monetBillCode": "CM-A, CM-B" },
  ]);
  await tell(robin, "bill", "CM-C");
  expect(await deliverEmails(db, table, later(5))).toMatchObject({ emails: 0 });
  expect(await deliverEmails(db, table, later(11))).toMatchObject({ emails: 1 });
});

test("someone who never signed in has no address, and that does not stop the others", async () => {
  await tell(await person("kit", false), "bill");
  await tell(robin, "bill");
  const table = new PretendTable();
  expect(await deliverEmails(db, table)).toEqual({ emails: 1, noEmail: 1 });
});

test("when Airtable fails, the next run tries again, but not after two days", async () => {
  await tell(robin, "bill");
  const broken = new PretendTable();
  broken.save = () => Promise.reject(new Error("down"));
  await expect(deliverEmails(db, broken)).rejects.toThrow("down");
  const table = new PretendTable();
  expect(await deliverEmails(db, table, later(3 * 24 * 60))).toMatchObject({ emails: 0 });
  expect(await emails()).toMatchObject([{ error: "too_late" }]);
  await tell(robin, "bill", "CM-B");
  await expect(deliverEmails(db, broken)).rejects.toThrow("down");
  expect(await deliverEmails(db, table)).toMatchObject({ emails: 1 });
});

test("Airtable gets 10 rows a request, matched on the Hack Club Auth ID", async () => {
  const real = globalThis.fetch;
  const fake = mock(async (_url: string, _init: RequestInit) => Response.json({}));
  globalThis.fetch = fake as unknown as typeof fetch;
  try {
    const rows = Array.from({ length: 21 }, (_, i) => ({ "Hack Club Auth ID": `ident!${i}` }));
    await new AirtableTable(new Airtable("secret-token", "appBase", 0)).save(rows);
    const bodies = fake.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
    expect(bodies.map((body) => body.records.length)).toEqual([10, 10, 1]);
    expect(bodies[0].performUpsert).toEqual({ fieldsToMergeOn: ["Hack Club Auth ID"] });

    globalThis.fetch = (async () =>
      new Response("robin@example.org", { status: 422 })) as unknown as typeof fetch;
    const failed = new AirtableTable(new Airtable("secret-token", "appBase", 0)).save(rows);
    await expect(failed).rejects.toThrow(/^Airtable answered 422$/);
  } finally {
    globalThis.fetch = real;
  }
});

test("without a token, nothing leaves Monet", () => {
  expect(getPeopleTable({})).toBeInstanceOf(PretendTable);
  expect(getPeopleTable({ AIRTABLE_TOKEN: "x", AIRTABLE_BASE_ID: "y" }).live).toBe(false);
});
