import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { readdirSync, readFileSync } from "node:fs";

import { copy } from "../src/lib/copy";
import type { Role } from "../src/lib/roles";
import { createCaller } from "../src/server/api/root";
import type { Db } from "../src/server/db";
import { auditLog, fundingSources, mcpRequests, outbox, people } from "../src/server/db/schema";
import { seed } from "../src/server/sample/seed";
import { createDatabase } from "./database";

const TODAY = "2027-01-13";
let database: Awaited<ReturnType<typeof createDatabase>>;
let db: Db;
let ids: Record<string, string>;
const as = (name: string, role: Role = "member") =>
  createCaller({
    viewer: { id: name, personId: ids[name]!, name, role },
    db,
    today: TODAY,
    via: "web",
  });
const robin = () => as("Robin Vale", "sponsor");
const sage = () => as("Sage Moreau", "sponsor");
const marlow = () => as("Marlow Dean", "operator");

beforeAll(async () => {
  database = await createDatabase("pages");
  db = database.db;
  ids = await seed(db, TODAY);
  for (const name of ["Newcomer", "Owner"]) {
    const [row] = await db.insert(people).values({ name }).returning();
    ids[name] = row!.id;
  }
});
afterAll(() => database?.drop());

test("the sample data goes in only once", async () => {
  await expect(seed(db, TODAY)).rejects.toThrow("already has seats");
});

test("someone new gets every page they may open, with nothing on it", async () => {
  const { pages } = as("Newcomer");
  expect((await pages.overview()).seats).toEqual([]);
  expect((await pages.team()).seats).toEqual([]);
  expect(await pages.billing()).toEqual({ hcb: "none", bills: [], sources: [] });
  expect((await pages.mcpServers()).mine).toEqual([]);
  expect(await pages.activity()).toEqual([]);
});

test("admin pages refuse anyone below an operator", async () => {
  for (const { pages } of [as("Theo Lind"), robin()])
    for (const page of ["admin", "waiting", "queue", "members", "mcpRequests"] as const)
      await expect(pages[page]()).rejects.toMatchObject({ code: "FORBIDDEN" });
});

test("a sponsor sees their own team, its requests, and only their own sources", async () => {
  const team = await robin().pages.team();
  expect(team.seats.map((s) => s.name)).toEqual([
    "Juno Park",
    "Kit Arroyo",
    "Ola Finch",
    "Robin Vale",
    "Theo Lind",
    "Wren Abbey",
  ]);
  expect(team.requests.map((r) => r.name)).toEqual(["Theo Lind"]);
  expect(team.options.sources.map((s) => s.label)).toEqual(["Lighthouse Program", "Reading Room"]);
  expect((await sage().pages.team()).requests).toEqual([]);
});

test("a transfer shows to both sponsors, and only the one who was asked can accept", async () => {
  const [forRobin] = (await robin().pages.team()).moves;
  const [forSage] = (await sage().pages.team()).moves;
  expect([forRobin?.canAccept, forSage?.canAccept]).toEqual([true, false]);
  expect(forRobin?.waitingOn).toBe("Lighthouse");
});

test("bills belong to whoever pays them", async () => {
  const { bills, sources } = await robin().pages.billing();
  expect(new Set(bills.map((b) => b.payer))).toEqual(new Set(["Robin Vale"]));
  expect(sources.map((s) => [s.label, s.rank, s.chargedCents])).toEqual([
    ["Lighthouse Program", 1, 1755],
    ["Reading Room", 2, 0],
  ]);
  expect((await as("Theo Lind").pages.billing()).bills).toEqual([]);
});

test("two sources can swap places, and nobody can change someone else's", async () => {
  const [first, backup] = (await robin().pages.billing()).sources;
  const change = { sourceId: backup!.id, rank: 1 as const, autopay: false, monthlyCapCents: 5000 };
  await expect(sage().sources.update(change)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await robin().sources.update(change);
  const after = (await robin().pages.billing()).sources;
  expect(after.map((s) => [s.id, s.rank])).toEqual([
    [backup!.id, 1],
    [first!.id, 2],
  ]);
  expect(after[0]).toMatchObject({ autopay: false, monthlyCapCents: 5000 });
  await robin().sources.update({ ...change, rank: 2, autopay: true, monthlyCapCents: null });
  expect(await db.$count(fundingSources, eq(fundingSources.personId, ids["Robin Vale"]!))).toBe(2);
});

test("a reminder is written once a day, as a dry run", async () => {
  const juno = (await robin().pages.team()).seats.find((s) => s.name === "Juno Park")!;
  await expect(sage().members.remind({ accountId: juno.id })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await robin().members.remind({ accountId: juno.id });
  await expect(robin().members.remind({ accountId: juno.id })).rejects.toThrow(
    copy.errors.remindedToday,
  );
  const [row] = await db
    .select()
    .from(outbox)
    .where(eq(outbox.dedupeKey, `reminder:${juno.id}:${TODAY}`));
  expect(row).toMatchObject({ dryRun: true, sentAt: null, payload: { cents: 800 } });
  const wren = (await robin().pages.team()).seats.find((s) => s.name === "Wren Abbey")!;
  await expect(robin().members.remind({ accountId: wren.id })).rejects.toThrow(
    copy.errors.nothingToPay,
  );
});

test("an MCP request is flagged as a duplicate, and only an owner can approve it", async () => {
  const input = {
    name: "atlas",
    url: "https://other.example.org/mcp",
    owner: "Theo",
    auth: "none" as const,
    dataAccess: "Nothing",
  };
  for (const url of ["javascript:alert(1)", "http://example.org/mcp"])
    await expect(as("Theo Lind").mcp.request({ ...input, url })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  const { id: requestId } = await as("Theo Lind").mcp.request(input);
  const waiting = (await marlow().pages.mcpRequests()).waiting;
  expect(waiting.map((r) => [r.name, r.duplicateOf])).toEqual([
    ["Atlas Search", "Atlas"],
    ["atlas", "Atlas"],
  ]);
  await expect(marlow().mcp.answer({ requestId, accept: true })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(robin().mcp.answer({ requestId, accept: false })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await as("Owner", "owner").mcp.answer({ requestId, accept: true });
  await expect(marlow().mcp.answer({ requestId, accept: false })).rejects.toThrow(
    copy.errors.alreadyAnswered,
  );
  const listed = await as("Newcomer").pages.mcpServers();
  expect(listed.servers.map((s) => s.name)).toEqual(["Atlas", "atlas"]);
  expect(await db.$count(mcpRequests, eq(mcpRequests.status, "waiting"))).toBe(1);
});

test("the queue lists open work, and unpaid seats an admin could start early", async () => {
  const queue = await marlow().pages.queue();
  expect(queue.tasks.map((t) => [t.name, t.action, t.to])).toEqual([
    ["Kit Arroyo", "invite", "premium"],
  ]);
  expect(queue.unpaid.map((b) => b.name)).toEqual(["Pia Rook"]);
  expect(queue.refunds.map((r) => [r.to, r.cents, r.mine])).toEqual([["Robin Vale", 1755, false]]);
  expect(queue.moves).toHaveLength(1);
});

test("the admin overview adds up seats and this renewal's money", async () => {
  const admin = await marlow().pages.admin();
  // The sidebar shows the same numbers.
  expect(await marlow().pages.waiting()).toEqual(admin.queue);
  // 13 people, without the one who is suspended.
  expect(admin.seats).toMatchObject({ taken: 12, waiting: 2, standard: 5, premium: 5 });
  // Collected: Wren, Bex and Idris renewed, plus Kit's new seat and Ola's upgrade.
  expect(admin.money).toMatchObject({ collected: 800 + 4000 + 800 + 1290 + 1755, failed: 0 });
  expect(admin.money.invoice).toBeNull();
  expect(admin.teams.map((t) => [t.name, t.members])).toEqual([
    ["Lighthouse", 6],
    ["Map Club", 4],
    ["Workshop", 3],
  ]);
  expect(JSON.stringify(await marlow().pages.members())).toContain("Workshop Fund");
});

test("activity shows people only what is theirs, and a sponsor only while someone is on the team", async () => {
  const about = async (caller: ReturnType<typeof as>) =>
    (await caller.pages.activity()).map((item) => `${item.what} ${item.about}`);
  expect(await about(robin())).toContain("seat.ask Theo Lind");
  expect(await about(as("Theo Lind"))).toContain("seat.ask Theo Lind");
  expect(await about(sage())).not.toContain("seat.ask Theo Lind");
  expect(await about(as("Theo Lind"))).not.toContain("member.add Kit Arroyo");
  expect(await about(marlow())).toContain("member.add Kit Arroyo");

  // Theo leaves Robin's team. Robin keeps the history but sees nothing that happens afterwards.
  const theo = (await marlow().pages.members()).seats.find((s) => s.name === "Theo Lind")!;
  const mapClub = (await marlow().pages.members()).options.teams.find(
    (t) => t.name === "Map Club",
  )!;
  await marlow().members.move({ accountId: theo.id, toTeamId: mapClub.id });
  await db.insert(auditLog).values({
    actorId: ids["Sage Moreau"]!,
    via: "web",
    action: "seat.change",
    target: theo.id,
    createdAt: new Date(Date.now() + 5 * 60_000),
  });
  expect(await about(robin())).toContain("seat.ask Theo Lind");
  expect(await about(robin())).not.toContain("seat.change Theo Lind");
  expect(await about(sage())).toContain("seat.change Theo Lind");
});

test("every logged action and every message has words on the activity page", () => {
  const code = ["src/server/actions", "src/server/airtable", "src/server/hcb"]
    .flatMap((folder) => readdirSync(folder).map((file) => `${folder}/${file}`))
    .concat("src/server/jobs.ts")
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  const found = (pattern: RegExp) => new Set([...code.matchAll(pattern)].map((match) => match[1]!));
  const actions = found(/action: "([a-z]+\.[a-z]+)"/g);
  // These are put together from a word and a status in the code.
  for (const built of ["accepted", "declined"]) actions.add(`seat.${built}`);
  for (const built of ["accepted", "declined"]) actions.add(`link.${built}`);
  for (const built of ["suspend", "remove"]) actions.add(`member.${built}`);
  for (const built of ["approved", "declined"]) actions.add(`mcp.${built}`);
  expect(Object.keys(copy.activityPage.changes).toSorted()).toEqual([...actions].toSorted());
  const notices = found(/notice: "([a-z_]+)"/g)
    .add("link_accepted")
    .add("link_declined")
    .add("mcp_approved")
    .add("mcp_declined");
  expect(Object.keys(copy.activityPage.messages).toSorted()).toEqual([...notices].toSorted());
});

test("a profile shows bills and changes only to whoever may see them", async () => {
  const { seats } = await robin().pages.team();
  const theirs = seats.find((seat) => seat.personId !== ids["Robin Vale"])!;
  const accountId = theirs.id;
  const own = await robin().members.profile({ accountId });
  expect(own).toMatchObject({ manage: true, changeSeat: "allow", operator: false });
  expect(own.options.sources.every((source) => source.personId === ids["Robin Vale"])).toBe(true);
  for (const other of [sage(), as("Newcomer")])
    await expect(other.members.profile({ accountId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(await marlow().members.profile({ accountId })).toMatchObject({ operator: true });

  const paidFor = seats.find(
    (seat) => seat.personId !== seat.team.sponsorId && seat.payer.id === seat.team.sponsorId,
  )!;
  const mine = await as(paidFor.name).members.profile({ accountId: paidFor.id });
  expect(mine).toMatchObject({ manage: false, changeSeat: "ask", bills: [] });
  expect(mine.options).toMatchObject({ teams: [], sources: [] });
  expect(mine.seat.source).toBeFalsy();
  await expect(robin().members.profile({ accountId: crypto.randomUUID() })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

test("a typed name can be corrected, but not one from Hack Club Auth", async () => {
  const [seat] = (await robin().pages.team()).seats.filter(
    (one) => one.personId !== ids["Robin Vale"],
  );
  const { id: accountId, personId, name } = seat!;
  await db.update(people).set({ hcaId: null }).where(eq(people.id, personId));
  await expect(robin().members.rename({ accountId, name: " " })).rejects.toThrow("Enter a name");
  await expect(sage().members.rename({ accountId, name: "Nope" })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  expect(await robin().members.rename({ accountId, name: " Kit Lane " })).toEqual({
    name: "Kit Lane",
  });
  await db.update(people).set({ hcaId: "ident!kit", name }).where(eq(people.id, personId));
  await expect(robin().members.rename({ accountId, name: "Nope" })).rejects.toThrow(
    "Hack Club account",
  );
});
