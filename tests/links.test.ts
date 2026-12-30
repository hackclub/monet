// Linking a Claude email that is not the Hack Club one. Everyone here is invented.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";

import { copy } from "../src/lib/copy";
import type { Role } from "../src/lib/roles";
import { linkByEmail } from "../src/server/actions/links";
import { createCaller } from "../src/server/api/root";
import type { Viewer } from "../src/server/api/trpc";
import type { Db } from "../src/server/db";
import {
  auditLog,
  bills,
  claudeAccounts,
  claudeMembers,
  linkRequests,
  memberships,
  outbox,
  people,
} from "../src/server/db/schema";
import { createDatabase } from "./database";

const TODAY = "2027-01-05";
let database: Awaited<ReturnType<typeof createDatabase>>;
let db: Db;
let robin: Viewer;
let sage: Viewer;
let op: Viewer;
let kit: Viewer;
let accountId: string;

beforeAll(async () => {
  database = await createDatabase("links");
  db = database.db;
});
afterAll(() => database?.drop());

const as = (viewer: Viewer) => createCaller({ viewer, db, today: TODAY, via: "web" });
async function person(name: string, role: Role): Promise<Viewer> {
  const [row] = await db
    .insert(people)
    .values({ name, role, hcaId: `hca-${name}` })
    .returning();
  return { id: name, personId: row!.id, name, role };
}

beforeEach(async () => {
  await database.truncate();
  robin = await person("Robin", "sponsor");
  sage = await person("Sage", "sponsor");
  op = await person("Op", "operator");
  kit = await person("Kit Real", "member");
  ({ accountId } = await as(robin).members.add({
    email: "kit@claude.example",
    name: "Kit",
    purpose: "Testing",
    seat: "standard",
    payer: "member",
  }));
});

const ask = (viewer: Viewer, email: string) => as(viewer).setup.requestLink({ email });
const requestOf = async (viewer: Viewer) =>
  (await db.select().from(linkRequests).where(eq(linkRequests.personId, viewer.personId))).find(
    (row) => row.status === "waiting",
  )!.id;
const told = async (notice: string) =>
  (await db.select().from(outbox))
    .map((row) => row.payload as { to: string; notice: string })
    .filter((payload) => payload.notice === notice)
    .map((payload) => payload.to);
const holder = async (id = accountId) =>
  (await db.select().from(claudeAccounts).where(eq(claudeAccounts.id, id)))[0]!.personId;
const listed = (email: string) =>
  db
    .insert(claudeMembers)
    .values({ email, name: "Listed", role: "User", status: "active", seat: "premium" });

test("a sponsor confirms the email, and the seat and its bill move over", async () => {
  await ask(kit, " Kit@Claude.example ".trim());
  expect(await told("link_request")).toEqual([robin.personId]);
  expect(await told("link_request_admin")).toEqual([]);
  expect((await as(kit).pages.overview()).asked).toEqual({
    email: "kit@claude.example",
    status: "waiting",
  });
  const { links } = await as(robin).pages.team();
  expect(links).toMatchObject([{ name: "Kit Real", holder: "Kit", state: "ready", mine: false }]);
  expect((await as(sage).pages.team()).links).toEqual([]);

  const requestId = links[0]!.id;
  for (const viewer of [sage, kit])
    await expect(as(viewer).setup.answerLink({ requestId, accept: true })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  expect(await holder()).not.toBe(kit.personId);

  await as(robin).setup.answerLink({ requestId, accept: true });
  expect(await holder()).toBe(kit.personId);
  expect((await db.select().from(memberships))[0]!.payerId).toBe(kit.personId);
  expect((await db.select().from(bills))[0]!.payerId).toBe(kit.personId);
  expect((await as(kit).pages.overview()).seats).toHaveLength(1);
  expect(await told("link_accepted")).toEqual([kit.personId]);
  await expect(as(robin).setup.answerLink({ requestId, accept: false })).rejects.toThrow(
    copy.errors.alreadyAnswered,
  );
});

test("asking looks the same whether or not the email has a seat", async () => {
  const other = await person("Other", "member");
  expect(await ask(kit, "kit@claude.example")).toEqual(await ask(other, "nobody@claude.example"));
  // Not on the pages they can open either.
  const seen = async (viewer: Viewer) => {
    const { asked, seats } = await as(viewer).pages.overview();
    const activity = await as(viewer).pages.activity();
    return { status: asked!.status, seats, activity: activity.map((a) => [a.what, a.about]) };
  };
  expect(await seen(kit)).toEqual(await seen(other));
  expect((await seen(kit)).activity).toEqual([["link.ask", null]]);
});

test("one request waits at a time, and only a few emails can be tried in a day", async () => {
  await ask(kit, "a@claude.example");
  const first = await requestOf(kit);
  await expect(ask(kit, "A@claude.example")).rejects.toThrow(copy.errors.alreadyAsked);
  await ask(kit, "kit@claude.example");
  // Whoever still looks at the old request cannot accept the new email by accident.
  await expect(as(op).setup.answerLink({ requestId: first, accept: true })).rejects.toThrow(
    copy.errors.alreadyAnswered,
  );
  for (const name of ["b", "c", "d"]) await ask(kit, `${name}@claude.example`);
  await expect(ask(kit, "e@claude.example")).rejects.toThrow(copy.errors.tooManyLinks);
  expect(await db.$count(linkRequests, eq(linkRequests.status, "waiting"))).toBe(1);
});

test("a seat that belongs to someone who signed in cannot be taken", async () => {
  await ask(kit, "kit@claude.example");
  await as(robin).setup.answerLink({ requestId: await requestOf(kit), accept: true });
  const other = await person("Other", "member");
  await ask(other, "kit@claude.example");
  // It is an admin's to look at now, not the sponsor's.
  expect((await as(robin).pages.team()).links).toEqual([]);
  expect((await as(op).pages.queue()).links).toMatchObject([
    { state: "taken", holder: "Kit Real" },
  ]);
  const requestId = await requestOf(other);
  await expect(as(robin).setup.answerLink({ requestId, accept: true })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(as(op).setup.answerLink({ requestId, accept: true })).rejects.toThrow(
    copy.errors.alreadyLinked,
  );
  await as(op).setup.answerLink({ requestId, accept: false });
  expect(await holder()).toBe(kit.personId);
  expect((await as(other).pages.overview()).asked?.status).toBe("declined");
  expect(await told("link_declined")).toEqual([other.personId]);
});

test("two people asking for one seat cannot both get it", async () => {
  const other = await person("Other", "member");
  await ask(kit, "kit@claude.example");
  await ask(other, "kit@claude.example");
  const answers = await Promise.allSettled(
    [await requestOf(kit), await requestOf(other)].map((requestId) =>
      as(op).setup.answerLink({ requestId, accept: true }),
    ),
  );
  expect(answers.map((a) => a.status).toSorted()).toEqual(["fulfilled", "rejected"]);
});

test("nobody confirms their own email", async () => {
  await ask(robin, "kit@claude.example");
  expect(await told("link_request_admin")).toEqual([op.personId]);
  await expect(
    as(robin).setup.answerLink({ requestId: await requestOf(robin), accept: true }),
  ).rejects.toThrow(copy.errors.ownLink);
  await ask(op, "op@claude.example");
  expect((await as(op).pages.queue()).links.map((link) => link.mine)).toEqual([false, true]);
  await expect(
    as(op).setup.answerLink({ requestId: await requestOf(op), accept: false }),
  ).rejects.toThrow(copy.errors.ownLink);
});

test("an admin picks a team for a seat that is on none", async () => {
  await listed("stelle@claude.example");
  await listed("sage@claude.example");
  await ask(kit, "stelle@claude.example");
  const { links, teams } = await as(op).pages.queue();
  expect(links).toMatchObject([{ state: "no_team", canSponsor: false }]);
  expect((await as(op).pages.waiting()).links).toBe(1);
  const answer = (requestId: string, teamId?: string) =>
    as(op).setup.answerLink({ requestId, accept: true, teamId, payer: "member" });
  const mine = links[0]!.id;
  await expect(answer(mine)).rejects.toThrow(copy.errors.pickTeam);
  await expect(answer(mine, "own")).rejects.toThrow(copy.errors.noSuchTeam);
  await answer(mine, teams[0]!.id);
  expect((await as(kit).pages.overview()).seats).toMatchObject([
    { email: "stelle@claude.example", seat: "premium", linked: true, payer: { id: kit.personId } },
  ]);
  // A sponsor without a team gets one of their own.
  await ask(sage, "sage@claude.example");
  await answer(await requestOf(sage), "own");
  expect((await as(sage).pages.team()).seats).toMatchObject([
    { personId: sage.personId, team: { name: "Sage's team", sponsorId: sage.personId } },
  ]);
});

test("an email nobody has a seat with can only be declined", async () => {
  await ask(kit, "typo@claude.example");
  expect((await as(op).pages.queue()).links).toMatchObject([{ state: "none" }]);
  await expect(
    as(op).setup.answerLink({ requestId: await requestOf(kit), accept: true }),
  ).rejects.toThrow(copy.errors.noSeatWithEmail);
  expect(await db.$count(linkRequests, eq(linkRequests.status, "waiting"))).toBe(1);
});

test("signing in with the same email connects the seat, once", async () => {
  await ask(kit, "kit@claude.example");
  const link = (viewer: Viewer, email: string) =>
    linkByEmail({ db, viewer, today: TODAY, via: "web" }, email);
  expect(await link(kit, "someone@claude.example")).toBe(false);
  expect(await link(kit, "KIT@claude.example")).toBe(true);
  expect(await holder()).toBe(kit.personId);
  // What they asked for has happened, so nobody has to answer it.
  expect(await db.$count(linkRequests, eq(linkRequests.status, "waiting"))).toBe(0);
  expect(await link(sage, "kit@claude.example")).toBe(false);
  expect(await holder()).toBe(kit.personId);
  expect(await db.$count(auditLog, eq(auditLog.action, "seat.match"))).toBe(1);
});
