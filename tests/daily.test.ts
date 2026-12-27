import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, asc, eq, like } from "drizzle-orm";

import type { TransferStatus } from "../src/lib/billing/bills";
import { addDays } from "../src/lib/billing/calendar";
import type { Seat } from "../src/lib/seats";
import { jobScope } from "../src/server/actions/core";
import { runDailyBilling } from "../src/server/actions/daily";
import { recordTransfer } from "../src/server/actions/payments";
import { createCaller } from "../src/server/api/root";
import type { Viewer } from "../src/server/api/trpc";
import type { Db } from "../src/server/db";
import {
  auditLog,
  bills,
  claudeAccounts,
  fundingSources,
  memberships,
  outbox,
  paymentBatches,
  people,
  refunds,
  seatTasks,
  teams,
} from "../src/server/db/schema";
import { createDatabase, signInToHcb } from "./database";

// Renewal is on January 26. The usual steps are on the 12th, 15th, 17th, 18th, 20th and 21st.
let database: Awaited<ReturnType<typeof createDatabase>>;
let db: Db;
let n = 0;

beforeAll(async () => {
  database = await createDatabase("daily");
  db = database.db;
});
afterAll(() => database?.drop());

/** The job works on everyone, so each test starts with nobody. */
async function reset() {
  await database.truncate();
}

type Options = { sources?: number; autopay?: boolean; cap?: number | null };
async function sponsor({ sources = 2, autopay = true, cap = null }: Options = {}) {
  const name = `sponsor${++n}`;
  const [row] = await db.insert(people).values({ name, role: "sponsor" }).returning();
  const personId = row!.id;
  await db.insert(teams).values({ sponsorId: personId, name });
  for (let rank = 1; rank <= sources; rank++)
    await db.insert(fundingSources).values({
      personId,
      hcbOrgId: `${name}-${rank}`,
      label: `${name} ${rank}`,
      rank,
      autopay,
      monthlyCapCents: cap,
    });
  await signInToHcb(db, personId);
  return { id: name, personId, name, role: "sponsor" } satisfies Viewer;
}
/** Someone who has been in Claude for a while. */
async function member(payer: Viewer, seat: Seat = "standard") {
  const createdAt = new Date("2026-11-01T12:00:00Z");
  const [person] = await db
    .insert(people)
    .values({ name: `member${++n}` })
    .returning();
  const [account] = await db
    .insert(claudeAccounts)
    .values({
      personId: person!.id,
      claudeEmail: `daily${n}@example.com`,
      status: "active",
      seat,
      createdAt,
    })
    .returning();
  const [team] = await db.select().from(teams).where(eq(teams.sponsorId, payer.personId));
  await db.insert(memberships).values({
    teamId: team!.id,
    accountId: account!.id,
    payerId: payer.personId,
    startsAt: createdAt,
  });
  return account!.id;
}
const as = (viewer: Viewer, today: string) => createCaller({ db, viewer, today, via: "web" });
const run = (day: string) => runDailyBilling(db, day);
/** Runs every day from one to another, with HCB answering each new transfer the same way. */
async function runThrough(from: string, to: string, answer?: TransferStatus) {
  for (let day = from; day <= to; day = addDays(day, 1)) {
    await run(day);
    if (answer) await answerAll(day, answer);
  }
}
async function answerAll(day: string, status: TransferStatus) {
  const waiting = await db
    .select()
    .from(paymentBatches)
    .where(eq(paymentBatches.status, "pending"));
  for (const { id: batchId } of waiting)
    await db.transaction((tx) => recordTransfer(jobScope(tx, day), { batchId, status }));
}
const billsOf = (accountId: string) =>
  db.select().from(bills).where(eq(bills.accountId, accountId)).orderBy(asc(bills.createdAt));
const seatOf = async (id: string) =>
  (await db.select().from(claudeAccounts).where(eq(claudeAccounts.id, id)))[0]!;
const batches = () => db.select().from(paymentBatches).orderBy(asc(paymentBatches.createdAt));
const messages = async (notice: string) =>
  (await db.select().from(outbox).where(eq(outbox.channel, "slack")).orderBy(asc(outbox.createdAt)))
    .map((row) => row.payload as { to: string; notice: string; cents: number; code: string })
    .filter((message) => message.notice === notice);
const snapshot = async () =>
  JSON.stringify([
    await db.select().from(bills).orderBy(bills.id),
    await db.select().from(claudeAccounts).orderBy(claudeAccounts.id),
    await db.select().from(paymentBatches).orderBy(paymentBatches.id),
    await db.select().from(refunds).orderBy(refunds.id),
    await db.select().from(seatTasks).orderBy(seatTasks.id),
    await db.select().from(outbox).orderBy(outbox.id),
    await db.select().from(auditLog).orderBy(auditLog.id),
  ]);

test("a month that goes well: one message, one transfer, everyone paid", async () => {
  await reset();
  const robin = await sponsor();
  const [a, b] = [await member(robin), await member(robin, "premium")];
  await runThrough("2027-01-08", "2027-01-11");
  expect(await billsOf(a)).toEqual([]);

  await runThrough("2027-01-12", "2027-01-26", "completed");
  expect(await messages("renewal")).toMatchObject([{ to: robin.personId, cents: 4800 }]);
  expect(await batches()).toMatchObject([
    { amountCents: 4800, role: "first", status: "completed", chargedOn: "2027-01-15" },
  ]);
  for (const id of [a, b])
    expect(await billsOf(id)).toMatchObject([{ status: "paid", billedOn: "2027-01-12" }]);
  expect(await messages("final_notice")).toEqual([]);
  expect(await seatOf(a)).toMatchObject({ status: "active", seat: "standard" });
});

test("running it again on the same day changes nothing, whatever the day", async () => {
  await reset();
  const robin = await sponsor();
  const off = await sponsor({ autopay: false });
  await member(robin);
  const leaving = await member(robin, "premium");
  await member(off);
  await as(robin, "2027-01-08").members.changeSeat({ accountId: leaving, seat: "standard" });
  for (let day = "2027-01-10"; day <= "2027-01-29"; day = addDays(day, 1)) {
    await run(day);
    await answerAll(day, "failed");
    const before = await snapshot();
    const again = await run(day);
    expect(Object.values(again).every((count) => count === 0)).toBe(true);
    expect(await snapshot()).toBe(before);
  }
});

test("two runs at the same moment do the work once", async () => {
  await reset();
  await member(await sponsor());
  await run("2027-01-12");
  await Promise.all([run("2027-01-15"), run("2027-01-15"), run("2027-01-15")]);
  expect(await batches()).toHaveLength(1);
});

test("when every charge fails: two tries, the backup, a last warning, then suspended", async () => {
  await reset();
  const robin = await sponsor();
  const id = await member(robin);
  await runThrough("2027-01-12", "2027-01-25", "failed");
  expect((await batches()).map((b) => [b.role, b.chargedOn])).toEqual([
    ["first", "2027-01-15"],
    ["first", "2027-01-17"],
    ["backup", "2027-01-18"],
  ]);
  expect(await messages("charge_failed")).toHaveLength(3);
  const { personId } = await seatOf(id);
  expect((await messages("final_notice")).map((m) => m.to).toSorted()).toEqual(
    [robin.personId, personId].toSorted(),
  );
  expect((await seatOf(id)).status).toBe("active");

  await run("2027-01-26");
  expect((await seatOf(id)).status).toBe("suspended");
  expect((await billsOf(id)).map((b) => b.status)).toEqual(["canceled"]);
  const tasks = await db.select().from(seatTasks).where(eq(seatTasks.accountId, id));
  expect(tasks).toMatchObject([{ action: "suspend", status: "open" }]);
  const [entry] = await db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.target, id), eq(auditLog.action, "member.suspend")));
  expect(entry).toMatchObject({ actorId: null, via: "job" });
});

test("a transfer HCB is still reviewing suspends nobody and is never repeated", async () => {
  await reset();
  const id = await member(await sponsor());
  await runThrough("2027-01-12", "2027-01-28");
  expect(await batches()).toHaveLength(1);
  expect((await seatOf(id)).status).toBe("active");
  expect((await billsOf(id)).map((b) => b.status)).toEqual(["charging"]);

  // HCB says no after renewal. They were never warned, so the steps start over.
  await answerAll("2027-01-28", "failed");
  await run("2027-01-29");
  expect((await seatOf(id)).status).toBe("active");
  expect(await billsOf(id)).toMatchObject([{ status: "open", billedOn: "2027-01-29" }]);
  await runThrough("2027-01-30", "2027-02-10", "failed");
  expect((await seatOf(id)).status).toBe("suspended");
});

test("hearing about the same transfer twice, or a timeout, changes nothing", async () => {
  await reset();
  const id = await member(await sponsor());
  await runThrough("2027-01-12", "2027-01-15", "unknown");
  await runThrough("2027-01-16", "2027-01-20");
  expect(await batches()).toMatchObject([{ status: "unknown" }]);
  const [batch] = await batches();
  const tell = (status: TransferStatus) =>
    db.transaction((tx) =>
      recordTransfer(jobScope(tx, "2027-01-20"), { batchId: batch!.id, status }),
    );
  expect(await tell("completed")).toBe("completed");
  expect(await tell("failed")).toBe("completed");
  expect((await billsOf(id)).map((b) => b.status)).toEqual(["paid"]);
});

test("a bill that cannot be charged is explained once, and the seat ends if nobody pays", async () => {
  await reset();
  const [off, none, small] = [
    await sponsor({ autopay: false }),
    await sponsor({ sources: 0 }),
    await sponsor({ cap: 500 }),
  ];
  const ids = [await member(off), await member(none), await member(small)];
  await runThrough("2027-01-12", "2027-01-25");
  expect(await batches()).toEqual([]);
  const holds = await Promise.all(ids.map(async (id) => (await billsOf(id))[0]!.hold));
  expect(holds).toEqual(["autopay_off", "no_source", "over_cap"]);
  expect((await messages("charge_held")).map((m) => m.to).toSorted()).toEqual(
    [off, none, small].map((s) => s.personId).toSorted(),
  );
  await run("2027-01-26");
  for (const id of ids) expect((await seatOf(id)).status).toBe("suspended");
});

test("days the job missed are caught up without skipping the warning", async () => {
  await reset();
  const id = await member(await sponsor());
  await run("2027-01-12");
  await run("2027-01-27");
  expect((await seatOf(id)).status).toBe("active");
  expect(await billsOf(id)).toMatchObject([{ status: "open", billedOn: "2027-01-27" }]);
  await runThrough("2027-01-28", "2027-02-02", "completed");
  expect((await billsOf(id)).map((b) => b.status)).toEqual(["paid"]);
});

test("someone added after bills go out still gets a renewal bill, even on the last day", async () => {
  await reset();
  const robin = await sponsor();
  await member(robin);
  await run("2027-01-12");
  const add = (email: string, day: string) =>
    as(robin, day).members.add({ purpose: "Testing", email, seat: "standard", payer: "sponsor" });
  const late = await add("late@example.com", "2027-01-14");
  await runThrough("2027-01-14", "2027-01-15", "completed");
  expect((await billsOf(late.accountId)).map((b) => b.kind)).toEqual(["new_seat", "renewal"]);

  // Free on the last day, after that day's run. Its first renewal is billed the next morning.
  await run("2027-01-25");
  await db.update(claudeAccounts).set({ createdAt: new Date("2026-11-01T12:00:00Z") });
  const last = await add("last@example.com", "2027-01-25");
  await db
    .update(claudeAccounts)
    .set({ createdAt: new Date("2027-01-25T20:00:00Z") })
    .where(eq(claudeAccounts.id, last.accountId));
  await run("2027-01-26");
  expect((await billsOf(last.accountId)).map((b) => [b.kind, b.amountCents])).toEqual([
    ["new_seat", 0],
    ["renewal", 800],
  ]);
});

test("someone who joins after renewal is not billed for it, and nor does a new price reach back", async () => {
  await reset();
  const robin = await sponsor();
  const old = await member(robin);
  await runThrough("2027-01-12", "2027-01-26", "completed");
  const added = await as(robin, "2027-01-28").members.add({
    purpose: "Testing",
    email: "after@example.com",
    seat: "premium",
    payer: "sponsor",
  });
  await db
    .update(claudeAccounts)
    .set({ createdAt: new Date("2027-01-28T12:00:00Z") })
    .where(eq(claudeAccounts.id, added.accountId));
  const owner = { ...robin, role: "owner" as const };
  await as(owner, "2027-01-29").admin.setPrices({ standard: 1000, premium: 5000 });
  await runThrough("2027-01-29", "2027-02-05", "completed");
  expect((await billsOf(added.accountId)).map((b) => b.kind)).toEqual(["new_seat"]);
  expect(await billsOf(old)).toHaveLength(1);
});

test("a downgrade waits for renewal, and one asked for on renewal day waits for the next", async () => {
  await reset();
  const robin = await sponsor();
  const [early, onTheDay] = [await member(robin, "premium"), await member(robin, "premium")];
  await as(robin, "2027-01-13").members.changeSeat({ accountId: early, seat: "standard" });
  await runThrough("2027-01-13", "2027-01-25", "completed");
  expect(await seatOf(early)).toMatchObject({ seat: "premium", renewalSeat: "standard" });
  await as(robin, "2027-01-26").members.changeSeat({ accountId: onTheDay, seat: "standard" });
  await run("2027-01-26");
  expect(await seatOf(early)).toMatchObject({ goalSeat: "standard", renewalSeat: null });
  expect(await seatOf(onTheDay)).toMatchObject({ goalSeat: null, renewalSeat: "standard" });
  const tasks = await db.select().from(seatTasks);
  expect(tasks).toMatchObject([
    { accountId: early, action: "change_seat", fromSeat: "premium", toSeat: "standard" },
  ]);
  expect((await billsOf(early)).map((b) => b.amountCents)).toEqual([800]);
});

test("paying for Standard but not the upgrade keeps Standard", async () => {
  await reset();
  const robin = await sponsor();
  const id = await member(robin);
  await runThrough("2027-01-12", "2027-01-15", "completed");
  await as(robin, "2027-01-16").members.changeSeat({ accountId: id, seat: "premium" });
  await runThrough("2027-01-16", "2027-01-16", "completed");
  expect((await seatOf(id)).goalSeat).toBe("premium");
  await runThrough("2027-01-17", "2027-02-01", "failed");
  expect(await seatOf(id)).toMatchObject({ status: "active", seat: "standard", goalSeat: null });
  expect((await billsOf(id)).map((b) => [b.kind, b.amountCents, b.status])).toEqual([
    ["renewal", 800, "paid"],
    ["upgrade", 929, "paid"],
    ["renewal", 3200, "canceled"],
  ]);
  // Nobody ever made the upgrade in Claude, so its money can go back.
  expect(await db.select().from(refunds)).toMatchObject([
    { amountCents: 929, reason: "never_delivered", status: "waiting" },
  ]);
});

test("a new seat nobody paid for by renewal is billed again at the new cycle's price", async () => {
  await reset();
  const robin = await sponsor({ sources: 0 });
  const { accountId } = await as(robin, "2027-01-20").members.add({
    purpose: "Testing",
    email: "slow@example.com",
    seat: "standard",
    payer: "sponsor",
  });
  await runThrough("2027-01-20", "2027-01-26");
  expect((await billsOf(accountId)).map((b) => [b.amountCents, b.status])).toEqual([
    [129, "canceled"],
    [774, "open"],
  ]);
});

test("someone who leaves after paying gets a refund to approve, and only one", async () => {
  await reset();
  const robin = await sponsor();
  const id = await member(robin);
  await runThrough("2027-01-12", "2027-01-15", "completed");
  await as(robin, "2027-01-16").members.end({ accountId: id, how: "remove" });
  await runThrough("2027-01-16", "2027-01-27");
  expect(await db.select().from(refunds)).toMatchObject([
    { amountCents: 800, reason: "not_renewing", status: "waiting" },
  ]);
});

test("everything it writes is a dry run", async () => {
  const rows = await db.select().from(outbox);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((row) => row.dryRun && row.sentAt === null)).toBe(true);
  expect(await db.$count(bills, like(bills.code, "CM-%"))).toBe(await db.$count(bills));
});
