import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { eq } from "drizzle-orm";

import { Airtable, type AirtableRow, type Fields } from "../src/server/airtable/client";
import { syncAirtable, syncedTables, type Base } from "../src/server/airtable/sync";
import type { Db } from "../src/server/db";
import {
  auditLog,
  bills,
  claudeAccounts,
  cycles,
  memberships,
  people,
  teams,
} from "../src/server/db/schema";
import { createDatabase } from "./database";

let database: Awaited<ReturnType<typeof createDatabase>>;
let db: Db;
beforeAll(async () => {
  database = await createDatabase("airtable");
  db = database.db;
});
afterAll(() => database?.drop());

/** Like Airtable: empty cells are left out, and a column that does not exist is refused. */
class PretendBase implements Base {
  tables: Record<string, AirtableRow[]> = { Teams: [], Seats: [], Bills: [] };
  writes = 0;
  private made = 0;
  list = (table: string) => Promise.resolve(structuredClone(this.tables[table]!));
  async create(table: string, rows: Fields[]) {
    for (const fields of rows) {
      const id = `rec${++this.made}`;
      const createdTime = new Date(this.made * 1000).toISOString();
      this.tables[table]!.push({ id, createdTime, fields: {} });
      this.set(table, id, fields);
    }
  }
  async update(table: string, rows: { id: string; fields: Fields }[]) {
    for (const { id, fields } of rows) this.set(table, id, fields);
  }
  set(table: string, id: string, fields: Fields) {
    this.writes++;
    const row = this.tables[table]!.find((one) => one.id === id)!;
    for (const [name, value] of Object.entries(fields)) {
      if (!syncedTables[table]!.some((column) => column.name === name)) throw new Error(name);
      if (value === null || value === "") delete row.fields[name];
      else row.fields[name] = value;
    }
  }
  edit = (table: string, fields: Fields) => this.set(table, this.tables[table]![0]!.id, fields);
}

let base: PretendBase;
let team: string;
let seat: string;
let sponsorId: string;
let memberId: string;
const run = () => syncAirtable(db, base, "2026-12-28");
const NOTHING = { added: 0, changed: 0, edits: 0 };
const cells = (table: string) => base.tables[table]!.map((row) => row.fields);
const purpose = async () => (await db.select().from(memberships))[0]!.purpose;
const teamName = async () => (await db.select().from(teams))[0]!.name;

beforeEach(async () => {
  await database.truncate();
  base = new PretendBase();
  const [sponsor] = await db.insert(people).values({ name: "Robin" }).returning();
  const [member] = await db.insert(people).values({ name: "Kit" }).returning();
  const [madeTeam] = await db
    .insert(teams)
    .values({ sponsorId: sponsor!.id, name: "Robin's team" })
    .returning();
  const [account] = await db
    .insert(claudeAccounts)
    .values({
      personId: member!.id,
      claudeEmail: "kit@example.org",
      status: "awaiting_payment",
      goalSeat: "premium",
    })
    .returning();
  sponsorId = sponsor!.id;
  memberId = member!.id;
  team = madeTeam!.id;
  seat = account!.id;
  await db
    .insert(memberships)
    .values({ teamId: team, accountId: seat, payerId: sponsor!.id, purpose: "Lesson plans" });
  const [cycle] = await db
    .insert(cycles)
    .values({ startsOn: "2026-12-26", renewsOn: "2027-01-26" })
    .returning();
  await db.insert(bills).values({
    code: "CM-1",
    cycleId: cycle!.id,
    accountId: seat,
    payerId: sponsor!.id,
    kind: "new_seat",
    seat: "premium",
    amountCents: 3871,
    billedOn: "2026-12-27",
  });
});

test("teams, seats and bills are copied once, and then only what changed", async () => {
  expect(await run()).toEqual({ added: 3, changed: 0, edits: 0 });
  expect(cells("Teams")).toMatchObject([{ Team: "Robin's team", Sponsor: "Robin" }]);
  expect(cells("Seats")).toEqual([
    {
      "Monet ID": seat,
      Person: "Kit",
      "Claude email": "kit@example.org",
      Team: "Robin's team",
      Status: "Awaiting payment",
      Seat: "Premium",
      "Paid by": "Robin",
      Purpose: "Lesson plans",
      "Person ID": memberId,
      "Team ID": team,
      "Payer ID": sponsorId,
    },
  ]);
  expect(cells("Bills")).toMatchObject([
    { Code: "CM-1", For: "New seat", Amount: 38.71, Status: "Open", Renewal: "2027-01-26" },
  ]);
  const { writes } = base;
  expect(await run()).toEqual(NOTHING);
  expect(base.writes).toBe(writes);
  await db.update(bills).set({ status: "paid" });
  expect(await run()).toEqual({ added: 0, changed: 1, edits: 0 });
  expect(cells("Bills")).toMatchObject([{ Status: "Paid" }]);
});

test("teams and people with the same name stay apart", async () => {
  const [twin] = await db.insert(people).values({ name: "Robin" }).returning();
  const [other] = await db
    .insert(teams)
    .values({ sponsorId: twin!.id, name: "Robin's team" })
    .returning();
  await run();
  expect(cells("Teams").map((row) => [row["Monet ID"], row["Sponsor ID"]])).toEqual([
    [team, sponsorId],
    [other!.id, twin!.id],
  ]);
  base.set("Teams", base.tables.Teams![1]!.id, { Team: "Events" });
  expect(await run()).toEqual({ added: 0, changed: 0, edits: 1 });
  expect(await teamName()).toBe("Robin's team");
  expect(cells("Seats")).toMatchObject([{ Team: "Robin's team", "Team ID": team }]);
});

test("a purpose or team name edited in Airtable reaches Monet, with an audit entry", async () => {
  await run();
  base.edit("Seats", { Purpose: "Writing guides\n" });
  base.edit("Teams", { Team: "Events" });
  expect(await run()).toEqual({ added: 0, changed: 1, edits: 2 });
  expect(await purpose()).toBe("Writing guides");
  expect(await teamName()).toBe("Events");
  expect(cells("Seats")).toMatchObject([{ Team: "Events" }]);
  const log = await db.select().from(auditLog);
  expect(log.map(({ action, via, actorId }) => ({ action, via, actorId }))).toEqual([
    { action: "team.rename", via: "airtable", actorId: null },
    { action: "member.purpose", via: "airtable", actorId: null },
  ]);
  expect(await run()).toEqual(NOTHING);
});

test("a purpose changed in Monet goes to Airtable, unless it was edited there too", async () => {
  await run();
  await db.update(memberships).set({ purpose: "From Monet" });
  expect(await run()).toMatchObject({ changed: 1, edits: 0 });
  expect(cells("Seats")).toMatchObject([{ Purpose: "From Monet" }]);
  await db.update(memberships).set({ purpose: "Monet again" });
  base.edit("Seats", { Purpose: "From Airtable" });
  expect(await run()).toMatchObject({ edits: 1 });
  expect(await purpose()).toBe("From Airtable");
});

test("money, seats, empty and overlong text are put back", async () => {
  await run();
  base.edit("Bills", { Status: "Paid", Amount: 0 });
  base.edit("Seats", { Seat: "Standard", "Paid by": "Kit", Purpose: null });
  base.edit("Teams", { Team: "x".repeat(101) });
  expect(await run()).toEqual({ added: 0, changed: 3, edits: 0 });
  expect(cells("Bills")).toMatchObject([{ Status: "Open", Amount: 38.71 }]);
  expect(cells("Seats")).toMatchObject([
    { Seat: "Premium", "Paid by": "Robin", Purpose: "Lesson plans" },
  ]);
  expect(cells("Teams")).toMatchObject([{ Team: "Robin's team" }]);
  expect(await db.$count(bills, eq(bills.status, "open"))).toBe(1);
  expect(await db.$count(auditLog)).toBe(0);
});

test("a seat that ended keeps its row, and its purpose can no longer change", async () => {
  await run();
  await db.update(memberships).set({ endsAt: new Date() });
  await db.update(claudeAccounts).set({ status: "removed" });
  base.edit("Seats", { Purpose: "Too late" });
  expect(await run()).toMatchObject({ added: 0, edits: 0 });
  expect(cells("Seats")).toMatchObject([{ Status: "Removed", Purpose: "Lesson plans" }]);
});

test("notes, rows people added and duplicates are left alone, and a deleted row comes back", async () => {
  await run();
  base.edit("Seats", { Notes: "Ask in January" });
  await base.create("Seats", [{ Person: "Typed by hand" }]);
  await base.create("Seats", [{ "Monet ID": seat, Purpose: "A copy" }]);
  expect(await run()).toEqual(NOTHING);
  expect(cells("Seats")).toHaveLength(3);
  expect(cells("Seats")[0]).toMatchObject({ Notes: "Ask in January" });
  base.tables.Teams = [];
  expect(await run()).toEqual({ added: 1, changed: 0, edits: 0 });
});

test("when Airtable refuses a change, the old text there is not taken for an edit", async () => {
  await run();
  await db.update(memberships).set({ purpose: "From Monet" });
  const { update } = base;
  base.update = () => Promise.reject(new Error("down"));
  await expect(run()).rejects.toThrow("down");
  base.update = update;
  expect(await run()).toMatchObject({ changed: 1, edits: 0 });
  expect(await purpose()).toBe("From Monet");
});

test("two runs never overlap", async () => {
  let release = () => {};
  const waiting = new Promise<void>((resolve) => (release = resolve));
  const { list } = base;
  let started = () => {};
  const reading = new Promise<void>((resolve) => (started = resolve));
  base.list = async (table) => {
    started();
    await waiting;
    return list(table);
  };
  const first = run();
  await reading;
  expect(await run()).toEqual({ busy: true });
  release();
  expect(await first).toMatchObject({ added: 3 });
});

test("requests are spaced out, every page is read, and only missing columns are added", async () => {
  const real = globalThis.fetch;
  const calls: { url: string; method: string; body: any; at: number }[] = [];
  let primary = "fld2";
  const record = { id: "rec1", createdTime: "2026-12-28T00:00:00.000Z", fields: {} };
  globalThis.fetch = mock(async (url: string, init: RequestInit) => {
    calls.push({
      url,
      method: init.method!,
      body: init.body && JSON.parse(String(init.body)),
      at: Date.now(),
    });
    const fields = [
      { id: "fld1", name: "Team" },
      { id: "fld2", name: "Monet ID" },
    ];
    if (url.includes("/meta/"))
      return Response.json({
        tables: [{ id: "tbl1", name: "Teams", primaryFieldId: primary, fields }],
      });
    return Response.json({ records: [record], ...(!url.includes("offset") && { offset: "p2" }) });
  }) as unknown as typeof fetch;
  try {
    const airtable = new Airtable("secret-token", "appBase", 60);
    expect(await airtable.list("Teams")).toHaveLength(2);
    expect(calls[1]!.url).toContain("offset=p2");
    // Timers can be a millisecond early.
    expect(calls[1]!.at - calls[0]!.at).toBeGreaterThanOrEqual(58);

    calls.length = 0;
    const { Teams, Bills } = syncedTables;
    const tables = { Teams: Teams!, Bills: Bills! };
    expect(await airtable.addMissing(tables, ["Teams", "Bills"])).toEqual([
      "Teams: Sponsor",
      "Teams: Notes",
      "Teams: Sponsor ID",
      "Bills",
    ]);
    expect(calls.map(({ method }) => method)).toEqual(["GET", "POST", "POST", "POST", "POST"]);
    expect(calls[4]!.body).toMatchObject({ name: "Bills" });

    // A table whose rows go by something else makes way for a new one, and keeps its rows.
    primary = "fld1";
    calls.length = 0;
    await airtable.addMissing({ Teams: Teams! }, ["Teams"]);
    expect(calls.map(({ method }) => method)).toEqual(["GET", "PATCH", "POST"]);
    expect(calls[1]!.url).toEndWith("/tables/tbl1");
    expect(calls[1]!.body).toEqual({ name: "Teams (old)" });
    expect(calls[2]!.body.fields[0]).toMatchObject({ name: "Monet ID" });
  } finally {
    globalThis.fetch = real;
  }
});
