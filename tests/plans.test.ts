import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { asc, eq } from "drizzle-orm";

import type { TransferStatus } from "../src/lib/billing/bills";
import { addDays, addMonths } from "../src/lib/billing/calendar";
import {
  coverageOf,
  donationCode,
  donationLink,
  isDonationExpected,
} from "../src/lib/billing/plans";
import type { Seat } from "../src/lib/seats";
import { jobScope } from "../src/server/actions/core";
import { runDailyBilling } from "../src/server/actions/daily";
import { recordTransfer } from "../src/server/actions/payments";
import { recordDonation } from "../src/server/actions/plans";
import { createCaller } from "../src/server/api/root";
import type { Viewer } from "../src/server/api/trpc";
import type { Db } from "../src/server/db";
import {
  bills,
  claudeAccounts,
  fundingSources,
  memberships,
  monthlyDonations,
  outbox,
  paymentBatches,
  people,
  refunds,
  teams,
} from "../src/server/db/schema";
import { createDatabase, signInToHcb } from "./database";

// Renewal is on the 26th. Bills go out on the 12th and are charged on the 15th.
let database: Awaited<ReturnType<typeof createDatabase>>;
let db: Db;
let robin: Viewer & { personId: string };
let operator: Viewer;
let n = 0;

beforeAll(async () => {
  database = await createDatabase("plans");
  db = database.db;
});
afterAll(() => database?.drop());
beforeEach(async () => {
  await database.truncate();
  const [row] = await db.insert(people).values({ name: "Robin", role: "sponsor" }).returning();
  robin = { id: "robin", personId: row!.id, name: "Robin", role: "sponsor" };
  const [op] = await db.insert(people).values({ name: "Op", role: "operator" }).returning();
  operator = { id: "op", personId: op!.id, name: "Op", role: "operator" };
  await db.insert(teams).values({ sponsorId: row!.id, name: "Team" });
  await db
    .insert(fundingSources)
    .values({ personId: row!.id, hcbOrgId: "org", label: "Org", rank: 1 });
  await signInToHcb(db, row!.id);
});

/** Someone with a seat Robin pays for, or Robin's own seat. */
async function seatFor(seat: Seat = "standard", own = false) {
  const createdAt = new Date("2026-11-01T12:00:00Z");
  let personId = robin.personId;
  if (!own) {
    const [person] = await db.insert(people).values({ name: "Member" }).returning();
    personId = person!.id;
  }
  const [account] = await db
    .insert(claudeAccounts)
    .values({ personId, claudeEmail: `p${++n}@example.com`, status: "active", seat, createdAt })
    .returning();
  const [team] = await db.select().from(teams);
  await db.insert(memberships).values({
    teamId: team!.id,
    accountId: account!.id,
    payerId: robin.personId,
    startsAt: createdAt,
  });
  return account!.id;
}
const as = (today: string, viewer: Viewer = robin) =>
  createCaller({ db, viewer, today, via: "web" });
const run = (day: string) => runDailyBilling(db, day);
async function answerAll(day: string, status: TransferStatus) {
  const waiting = await db
    .select()
    .from(paymentBatches)
    .where(eq(paymentBatches.status, "pending"));
  for (const { id: batchId } of waiting)
    await db.transaction((tx) => recordTransfer(jobScope(tx, day), { batchId, status }));
}
async function runThrough(from: string, to: string, answer: TransferStatus = "completed") {
  for (let day = from; day <= to; day = addDays(day, 1)) {
    await run(day);
    await answerAll(day, answer);
  }
}
const billsOf = (accountId: string) =>
  db.select().from(bills).where(eq(bills.accountId, accountId)).orderBy(asc(bills.createdAt));
const batches = () => db.select().from(paymentBatches).orderBy(asc(paymentBatches.createdAt));
const refundRows = () => db.select().from(refunds).orderBy(asc(refunds.createdAt));
const seatOf = async (id: string) =>
  (await db.select().from(claudeAccounts).where(eq(claudeAccounts.id, id)))[0]!;
const notices = async (notice: string) =>
  (await db.select().from(outbox).where(eq(outbox.channel, "slack"))).filter(
    (row) => (row.payload as { notice?: string }).notice === notice,
  );
const donate = (id: string, on: string, text: string, cents: number, hcbDonorId = "donor") =>
  db.transaction((tx) =>
    recordDonation(jobScope(tx, on), { hcbDonationId: id, hcbDonorId, text, cents, on }),
  );
const codeOf = async () => (await db.select().from(monthlyDonations))[0]!.code;
/** Pays for months ahead on January 5, before that month's bills go out. */
async function prepay(accountId: string, how: 6 | 12 = 6) {
  await as("2027-01-05").members.setPlan({ accountId, how });
  await runThrough("2027-01-05", "2027-01-05");
}

test("months end on the last day when a month is shorter", () => {
  expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
  expect(addMonths("2027-01-26", 12)).toBe("2028-01-26");
  expect(addMonths("2027-01-26", -1)).toBe("2026-12-26");
});

test("a plan reaches less far once months were refunded, but not while a refund waits", () => {
  const plan = {
    id: "p",
    accountId: "a",
    seat: "standard" as const,
    cents: 6000,
    months: 6,
    coversFrom: "2027-01-26",
  };
  const refund = { id: "r", billId: "p", cents: 3000, reason: "not_renewing" as const };
  expect(coverageOf(plan, [{ ...refund, status: "waiting" }]).until).toBe("2027-07-26");
  expect(coverageOf(plan, [{ ...refund, status: "sent" }]).until).toBe("2027-04-26");
});

test("a donation link carries the code where every monthly charge shows it", () => {
  const link = donationLink("http://localhost/start/example", {
    donor: "Robin",
    code: "CM-7",
    cents: 2000,
    monthly: true,
  });
  const params = new URL(link).searchParams;
  expect(params.get("monthly")).toBe("true");
  expect(params.get("amount")).toBe("2000");
  expect(donationCode(params.get("name")!)).toBe("CM-7");
  expect(donationCode("Robin [CM-7] [CM-8]")).toBeNull();
  expect(donationCode("Robin CM-7")).toBeNull();
  expect(isDonationExpected("2027-01-14", "2027-02-16")).toBe(true);
  expect(isDonationExpected("2027-01-14", "2027-02-17")).toBe(false);
  expect(isDonationExpected(null, "2027-02-17")).toBe(false);
});

test("six months ahead: one transfer, then no bill until the plan ends", async () => {
  const id = await seatFor();
  await as("2027-01-05").members.setPlan({ accountId: id, how: 6 });
  expect(await billsOf(id)).toMatchObject([{ kind: "plan", months: 6, status: "open" }]);
  const price = (await billsOf(id))[0]!.amountCents / 6;

  await runThrough("2027-01-05", "2027-01-05");
  // The days on which a bill, a charge, a warning or a suspension would happen.
  for (let month = 1; month <= 6; month++)
    for (const day of ["12", "15", "20", "26"])
      await runThrough(`2027-0${month}-${day}`, `2027-0${month}-${day}`);
  expect(await batches()).toMatchObject([{ kind: "plan", amountCents: price * 6 }]);
  expect(await billsOf(id)).toMatchObject([{ status: "paid", coversFrom: "2027-01-26" }]);
  expect(await seatOf(id)).toMatchObject({ status: "active", seat: "standard" });
  expect((await as("2027-06-20").pages.team()).seats[0]).toMatchObject({
    paidUntil: "2027-07-26",
    owedCents: 0,
  });

  await runThrough("2027-07-12", "2027-07-15");
  expect((await billsOf(id))[1]).toMatchObject({ kind: "renewal", amountCents: price });
});

test("a plan paid while a renewal bill is out replaces that bill", async () => {
  const id = await seatFor();
  await run("2027-01-12");
  await as("2027-01-13").members.setPlan({ accountId: id, how: 12 });
  await runThrough("2027-01-13", "2027-01-26");
  expect(await billsOf(id)).toMatchObject([
    { kind: "renewal", status: "canceled" },
    { kind: "plan", status: "paid", coversFrom: "2027-01-26" },
  ]);
  expect(await batches()).toHaveLength(1);
});

test("a plan paid after this renewal was settled starts with the next one", async () => {
  const id = await seatFor();
  await runThrough("2027-01-12", "2027-01-15");
  await as("2027-01-16").members.setPlan({ accountId: id, how: 6 });
  await runThrough("2027-01-16", "2027-01-16");
  expect((await billsOf(id))[1]).toMatchObject({ kind: "plan", coversFrom: "2027-02-26" });
});

test("choosing again replaces a plan nobody paid for", async () => {
  const id = await seatFor();
  const { members } = as("2027-01-05");
  await members.setPlan({ accountId: id, how: 6 });
  await members.setPlan({ accountId: id, how: 12 });
  await members.setPlan({ accountId: id, how: "each_month" });
  expect(await billsOf(id)).toMatchObject([
    { months: 6, status: "canceled" },
    { months: 12, status: "canceled" },
  ]);
});

test("only the payer can choose, and not while a plan runs or is being paid", async () => {
  const id = await seatFor();
  await expect(
    as("2027-01-05", operator).members.setPlan({ accountId: id, how: 6 }),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });

  const { members } = as("2027-01-05");
  await members.setPlan({ accountId: id, how: 6 });
  await run("2027-01-05");
  await expect(members.setPlan({ accountId: id, how: 12 })).rejects.toThrow("being paid");
  await expect(members.changeSeat({ accountId: id, seat: "premium" })).rejects.toThrow(
    "being paid",
  );
  await answerAll("2027-01-05", "completed");
  await expect(members.setPlan({ accountId: id, how: "each_month" })).rejects.toThrow("already");
});

test("during a plan the seat can grow for the difference, but not shrink", async () => {
  const premium = await seatFor("premium");
  await prepay(premium);
  await expect(
    as("2027-01-06").members.changeSeat({ accountId: premium, seat: "standard" }),
  ).rejects.toThrow("cannot get smaller");

  const id = await seatFor();
  await as("2027-01-06").members.setPlan({ accountId: id, how: 6 });
  await runThrough("2027-01-06", "2027-01-06");
  await as("2027-01-07").members.changeSeat({ accountId: id, seat: "premium" });
  await runThrough("2027-01-07", "2027-01-12");
  const { monthly } = (await as("2027-01-12").pages.team()).options.prices;
  expect((await billsOf(id)).find((bill) => bill.kind === "renewal")).toMatchObject({
    seat: "premium",
    amountCents: monthly.premium - monthly.standard,
  });
});

test("leaving during a plan offers back the months not used, once", async () => {
  const id = await seatFor();
  await prepay(id);
  const [plan] = await billsOf(id);
  await as("2027-02-10").members.end({ accountId: id, how: "remove" });
  await run("2027-02-10");
  await run("2027-03-01");
  expect(await refundRows()).toMatchObject([
    { billId: plan!.id, status: "waiting", amountCents: (plan!.amountCents / 6) * 5 },
  ]);
  await signInToHcb(db, operator.personId, true);
  await as("2027-03-01", operator).admin.approveRefund({ refundId: (await refundRows())[0]!.id });
  await run("2027-03-02");
  expect(await refundRows()).toHaveLength(1);
});

test("a plan that completes after its seat ended is refunded in full", async () => {
  const id = await seatFor();
  await as("2027-01-05").members.setPlan({ accountId: id, how: 6 });
  await run("2027-01-05");
  await as("2027-01-05").members.end({ accountId: id, how: "suspend" });
  await answerAll("2027-01-06", "completed");
  await run("2027-01-06");
  const [plan] = await billsOf(id);
  expect(await refundRows()).toMatchObject([{ amountCents: plan!.amountCents }]);
});

test("a plan whose charge fails after its seat ended is not tried again", async () => {
  const id = await seatFor();
  await as("2027-01-05").members.setPlan({ accountId: id, how: 6 });
  await run("2027-01-05");
  await as("2027-01-05").members.end({ accountId: id, how: "remove" });
  await runThrough("2027-01-06", "2027-01-10", "failed");
  expect(await billsOf(id)).toMatchObject([{ kind: "plan", status: "canceled" }]);
  expect(await batches()).toHaveLength(1);
});

test("an unpaid plan survives a renewal, and is dropped after a month", async () => {
  await db.update(fundingSources).set({ monthlyCapCents: 5000 });
  const id = await seatFor();
  await as("2027-01-20").members.setPlan({ accountId: id, how: 12 });
  await runThrough("2027-01-20", "2027-02-19");
  const plan = async () => (await billsOf(id)).find((bill) => bill.kind === "plan");
  expect(await plan()).toMatchObject({ status: "open", hold: "over_cap" });
  await run("2027-02-20");
  expect(await plan()).toMatchObject({ status: "canceled" });
  expect(await seatOf(id)).toMatchObject({ status: "active" });
});

test("a monthly donation pays each renewal, so HCB is never charged", async () => {
  const id = await seatFor("standard", true);
  await as("2027-01-05").members.setPlan({ accountId: id, how: "donation" });
  const [{ amountCents: cents } = { amountCents: 0 }] = await db.select().from(monthlyDonations);
  const name = `Robin [${await codeOf()}]`;
  await run("2027-01-12");
  await donate("d1", "2027-01-14", name, cents);
  expect(await donate("d1", "2027-01-14", name, cents)).toBeNull();
  await runThrough("2027-01-14", "2027-02-15");
  // Hidden names arrive without the code, so the donor's ID has to be enough.
  await donate("d2", "2027-02-16", "Anonymous", cents);
  await runThrough("2027-02-16", "2027-02-27");

  expect(await batches()).toEqual([]);
  expect(await notices("final_notice")).toEqual([]);
  expect(await billsOf(id)).toMatchObject([{ status: "paid" }, { status: "paid" }]);
  expect(await seatOf(id)).toMatchObject({ status: "active" });
});

test("when a monthly donation stops, the renewal is charged as usual", async () => {
  const id = await seatFor("standard", true);
  await as("2027-01-05").members.setPlan({ accountId: id, how: "donation" });
  const [row] = await db.select().from(monthlyDonations);
  await donate("d1", "2027-01-14", `[${row!.code}]`, row!.amountCents);
  await runThrough("2027-01-14", "2027-02-16");
  expect(await batches()).toEqual([]);
  await runThrough("2027-02-17", "2027-02-17");
  expect(await batches()).toMatchObject([{ status: "completed", amountCents: row!.amountCents }]);
});

test("a donation that is too small leaves the rest to charge", async () => {
  const id = await seatFor("standard", true);
  await as("2027-01-05").members.setPlan({ accountId: id, how: "donation" });
  const [row] = await db.select().from(monthlyDonations);
  await run("2027-01-12");
  await donate("d1", "2027-01-14", `[${row!.code}]`, row!.amountCents - 500);
  await runThrough("2027-01-14", "2027-01-15");
  expect(await batches()).toMatchObject([{ status: "completed", amountCents: 500 }]);
  await run("2027-01-16");
  expect(await refundRows()).toEqual([]);
});

test("a donation after the seat ended is offered back, and strangers' donations are ignored", async () => {
  const id = await seatFor("standard", true);
  await as("2027-01-05").members.setPlan({ accountId: id, how: "donation" });
  const [row] = await db.select().from(monthlyDonations);
  expect(await donate("x1", "2027-01-06", "Someone", 2000, "stranger")).toBeNull();
  expect(await donate("x2", "2027-01-06", "[CM-999999]", 2000, "stranger")).toBeNull();
  await as("2027-01-07").members.end({ accountId: id, how: "remove" });
  await donate("d1", "2027-01-08", `[${row!.code}]`, row!.amountCents);
  await run("2027-01-08");
  expect(await refundRows()).toMatchObject([{ amountCents: row!.amountCents, status: "waiting" }]);
  expect(await db.select().from(monthlyDonations)).toMatchObject([{ status: "ended" }]);
});

test("a monthly donation is only for your own seat", async () => {
  const id = await seatFor();
  await expect(
    as("2027-01-05").members.setPlan({ accountId: id, how: "donation" }),
  ).rejects.toThrow("your own seat");
});

test("a new payer starts without the old payer's plan or donation", async () => {
  const id = await seatFor();
  await as("2027-01-05").members.setPlan({ accountId: id, how: 6 });
  await as("2027-01-05").members.setPayer({ accountId: id, payer: "member" });
  expect(await billsOf(id)).toMatchObject([{ kind: "plan", status: "canceled" }]);
});
