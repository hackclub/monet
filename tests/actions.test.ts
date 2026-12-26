import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, isNull, sql } from "drizzle-orm";

import type { Role } from "../src/lib/roles";
import { currentCycle, inTransaction } from "../src/server/actions/core";
import { settleBill } from "../src/server/actions/seats";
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
  paymentBatchBills,
  paymentBatches,
  people,
  refunds,
  seatRequests,
  seatTasks,
  teamMoves,
} from "../src/server/db/schema";
import { DryRunProvider } from "../src/server/seats/provider";
import { createDatabase } from "./database";

const TODAY = "2027-01-08";
let database: Awaited<ReturnType<typeof createDatabase>>;
let db: Db;
let n = 0;

beforeAll(async () => {
  database = await createDatabase("actions");
  db = database.db;
});
afterAll(() => database?.drop());

async function person(role: Role): Promise<Viewer> {
  const name = `${role}${++n}`;
  const [row] = await db
    .insert(people)
    .values({ name, role, hcaId: `ident!${name}` })
    .returning();
  return { id: name, personId: row!.id, name, role };
}
const as = (viewer: Viewer, today = TODAY) => createCaller({ db, viewer, today, via: "web" });
const context = (viewer: Viewer, today = TODAY) => ({ db, viewer, today, via: "web" as const });

const seatOf = async (id: string) =>
  (await db.select().from(claudeAccounts).where(eq(claudeAccounts.id, id)))[0]!;
const billsOf = (id: string) =>
  db.select().from(bills).where(eq(bills.accountId, id)).orderBy(bills.createdAt);
const tasksOf = (id: string) =>
  db.select().from(seatTasks).where(eq(seatTasks.accountId, id)).orderBy(seatTasks.createdAt);
const teamOf = async (id: string) =>
  (
    await db
      .select()
      .from(memberships)
      .where(and(eq(memberships.accountId, id), isNull(memberships.endsAt)))
  )[0]!;

async function pay(viewer: Viewer, accountId: string) {
  const open = (await billsOf(accountId)).find((b) => b.status === "open")!;
  return inTransaction(context(viewer), (scope) => settleBill(scope, open));
}
/** Someone on this sponsor's team whose seat is already confirmed in Claude. */
async function member(sponsor: Viewer, over: { payer?: "sponsor" | "member"; who?: Viewer } = {}) {
  const { accountId } = await as(sponsor).members.add({
    purpose: "Testing",
    email: `seat${++n}@example.com`,
    seat: "standard",
    payer: over.payer ?? "sponsor",
  });
  await pay(sponsor, accountId);
  await db.update(seatTasks).set({ status: "verified" }).where(eq(seatTasks.accountId, accountId));
  const personId = over.who?.personId;
  if (personId && over.payer === "member")
    await db
      .update(memberships)
      .set({ payerId: personId })
      .where(eq(memberships.accountId, accountId));
  await db
    .update(claudeAccounts)
    .set({ status: "active", seat: "standard", goalSeat: null, ...(personId && { personId }) })
    .where(eq(claudeAccounts.id, accountId));
  return accountId;
}

describe("adding someone", () => {
  test("bills the sponsor, and no admin is asked until it is paid", async () => {
    const sponsor = await person("sponsor");
    const added = await as(sponsor).members.add({
      purpose: "Testing",
      email: "  New@Example.com ".trim(),
      seat: "premium",
      payer: "sponsor",
    });
    // 4000 × 17 ÷ 31
    expect(added.cents).toBe(2194);
    expect(added.code).toMatch(/^CM-\d+$/);
    expect(await seatOf(added.accountId)).toMatchObject({
      claudeEmail: "new@example.com",
      status: "awaiting_payment",
      seat: null,
    });
    expect(await tasksOf(added.accountId)).toEqual([]);

    await pay(sponsor, added.accountId);
    expect(await seatOf(added.accountId)).toMatchObject({ status: "queued", goalSeat: "premium" });
    expect(await tasksOf(added.accountId)).toMatchObject([{ action: "invite", toSeat: "premium" }]);
  });

  test("they can pay for themselves", async () => {
    const { accountId } = await as(await person("sponsor")).members.add({
      purpose: "Testing",
      email: "self@example.com",
      seat: "standard",
      payer: "member",
    });
    const { personId } = await seatOf(accountId);
    expect((await billsOf(accountId))[0]!.payerId).toBe(personId);
  });

  test("on the last day of a cycle it is free, so it goes straight to the queue", async () => {
    const { accountId, cents } = await as(await person("sponsor"), "2027-01-25").members.add({
      purpose: "Testing",
      email: "lastday@example.com",
      seat: "standard",
      payer: "sponsor",
    });
    expect(cents).toBe(0);
    expect((await seatOf(accountId)).status).toBe("queued");
  });

  test("members cannot, and sponsors cannot add to another team", async () => {
    const input = {
      purpose: "Testing",
      email: "no@example.com",
      seat: "standard",
      payer: "sponsor",
    } as const;
    await expect(as(await person("member")).members.add(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const { teamId } = await teamOf(await member(await person("sponsor")));
    await expect(
      as(await person("sponsor")).members.add({ ...input, teamId }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await as(await person("operator")).members.add({ ...input, teamId });
  });

  test("the same email twice at once adds one person", async () => {
    const sponsor = await person("sponsor");
    const add = () =>
      as(sponsor).members.add({
        purpose: "Testing",
        email: "twice@example.com",
        seat: "standard",
        payer: "sponsor",
      });
    const results = await Promise.allSettled([add(), add(), add()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  test("a sponsored member needs a purpose, and your own seat does not", async () => {
    const sponsor = await person("sponsor");
    const seat = { seat: "standard", payer: "sponsor" } as const;
    const { members } = as(sponsor);
    const email = "why@example.com";
    await expect(members.add({ ...seat, email })).rejects.toThrow("what this person will use");
    await expect(members.add({ ...seat, email, purpose: "  " })).rejects.toThrow("what this");
    const { accountId } = await members.add({ ...seat, email, purpose: " Lesson plans " });
    const [row] = await db.select().from(memberships).where(eq(memberships.accountId, accountId));
    expect(row!.purpose).toBe("Lesson plans");
    // Saying it is your own seat does not get around it.
    await pay(sponsor, accountId);
    await members.end({ accountId, how: "remove" });
    await db.update(seatTasks).set({ status: "clicked" }).where(eq(seatTasks.accountId, accountId));
    await expect(members.add({ ...seat, email, self: true })).rejects.toThrow("what this");
    await members.add({ ...seat, email: "me@example.com", self: true });
  });

  test("someone removed can come back once the admin has finished", async () => {
    const sponsor = await person("sponsor");
    const accountId = await member(sponsor);
    const { claudeEmail: email } = await seatOf(accountId);
    await as(sponsor).members.end({ accountId, how: "remove" });
    const back = () =>
      as(sponsor).members.add({ purpose: "Testing", email, seat: "standard", payer: "sponsor" });
    await expect(back()).rejects.toThrow("still taking away");
    await db.update(seatTasks).set({ status: "clicked" }).where(eq(seatTasks.accountId, accountId));
    expect((await back()).accountId).toBe(accountId);
  });
});

describe("changing a seat", () => {
  test("an upgrade is billed now, and reaches the queue once paid", async () => {
    const sponsor = await person("sponsor");
    const accountId = await member(sponsor);
    expect(await as(sponsor).members.changeSeat({ accountId, seat: "premium" })).toEqual({
      status: "billed",
      cents: 1755,
    });
    expect(await seatOf(accountId)).toMatchObject({ seat: "standard", goalSeat: null });
    await expect(as(sponsor).members.changeSeat({ accountId, seat: "premium" })).rejects.toThrow(
      "already been asked",
    );
    await pay(sponsor, accountId);
    expect(await seatOf(accountId)).toMatchObject({ seat: "standard", goalSeat: "premium" });
    expect((await tasksOf(accountId)).at(-1)).toMatchObject({
      action: "change_seat",
      fromSeat: "standard",
      toSeat: "premium",
      status: "open",
    });
  });

  test("a downgrade waits for renewal, and asking for the current seat undoes it", async () => {
    const sponsor = await person("sponsor");
    const accountId = await member(sponsor);
    await db
      .update(claudeAccounts)
      .set({ seat: "premium" })
      .where(eq(claudeAccounts.id, accountId));
    const change = (seat: "standard" | "premium") =>
      as(sponsor).members.changeSeat({ accountId, seat });
    expect((await change("standard")).status).toBe("scheduled");
    expect(await seatOf(accountId)).toMatchObject({ seat: "premium", renewalSeat: "standard" });
    expect((await change("premium")).status).toBe("undone");
    expect((await seatOf(accountId)).renewalSeat).toBeNull();
    await expect(change("premium")).rejects.toThrow("already have that seat");
  });

  test("an unpaid upgrade can be undone, but not one HCB is already moving money for", async () => {
    const sponsor = await person("sponsor");
    const accountId = await member(sponsor);
    const change = (seat: "standard" | "premium") =>
      as(sponsor).members.changeSeat({ accountId, seat });
    await change("premium");
    expect((await change("standard")).status).toBe("undone");
    expect((await billsOf(accountId)).at(-1)!.status).toBe("canceled");
    await change("premium");
    await db
      .update(bills)
      .set({ status: "charging" })
      .where(and(eq(bills.accountId, accountId), eq(bills.status, "open")));
    await expect(change("standard")).rejects.toThrow("being paid for");
  });

  test.each(["member", "sponsor"] as const)(
    "a %s on someone else's team asks first, as the other person pays",
    async (role) => {
      const [sponsor, who] = [await person("sponsor"), await person(role)];
      const accountId = await member(sponsor, { who });
      const ask = () => as(who).members.changeSeat({ accountId, seat: "premium" });
      expect((await ask()).status).toBe("asked");
      await expect(ask()).rejects.toThrow("already been asked");
      expect(await billsOf(accountId)).toHaveLength(1);

      const [request] = await db
        .select()
        .from(seatRequests)
        .where(eq(seatRequests.accountId, accountId));
      const answer = { requestId: request!.id, accept: true };
      await expect(as(who).members.answerSeatRequest(answer)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await as(sponsor).members.answerSeatRequest(answer);
      expect((await billsOf(accountId)).at(-1)).toMatchObject({
        kind: "upgrade",
        payerId: sponsor.personId,
      });
      await expect(as(sponsor).members.answerSeatRequest(answer)).rejects.toThrow("already dealt");
    },
  );

  test("a member who pays for themselves does not have to ask", async () => {
    const who = await person("member");
    const accountId = await member(await person("sponsor"), { who, payer: "member" });
    expect((await as(who).members.changeSeat({ accountId, seat: "premium" })).status).toBe(
      "billed",
    );
  });

  test("another sponsor cannot touch the seat at all", async () => {
    const accountId = await member(await person("sponsor"));
    const other = as(await person("sponsor")).members;
    const forbidden = { code: "FORBIDDEN" };
    await expect(other.changeSeat({ accountId, seat: "premium" })).rejects.toMatchObject(forbidden);
    await expect(other.end({ accountId, how: "remove" })).rejects.toMatchObject(forbidden);
    await expect(other.setPayer({ accountId, payer: "member" })).rejects.toMatchObject(forbidden);
  });
});

describe("suspending and removing", () => {
  test("cancels what is unpaid and asks an admin to do it in Claude", async () => {
    const sponsor = await person("sponsor");
    const accountId = await member(sponsor);
    await as(sponsor).members.changeSeat({ accountId, seat: "premium" });
    await as(sponsor).members.end({ accountId, how: "suspend" });
    expect((await billsOf(accountId)).map((b) => b.status)).toEqual(["paid", "canceled"]);
    expect((await tasksOf(accountId)).at(-1)).toMatchObject({ action: "suspend", status: "open" });
    expect(await teamOf(accountId)).toBeDefined();

    await as(sponsor).members.end({ accountId, how: "remove" });
    expect((await tasksOf(accountId)).map((t) => [t.action, t.status])).toEqual([
      ["invite", "verified"],
      ["suspend", "canceled"],
      ["remove", "open"],
    ]);
    expect(await teamOf(accountId)).toBeUndefined();
  });

  test("someone who was never invited needs no admin", async () => {
    const sponsor = await person("sponsor");
    const { accountId } = await as(sponsor).members.add({
      purpose: "Testing",
      email: "early@example.com",
      seat: "standard",
      payer: "sponsor",
    });
    await pay(sponsor, accountId);
    await as(sponsor).members.end({ accountId, how: "remove" });
    expect((await tasksOf(accountId)).map((t) => [t.action, t.status])).toEqual([
      ["invite", "canceled"],
    ]);
  });

  test("a payment that lands after someone left does not give them a seat", async () => {
    const sponsor = await person("sponsor");
    const { accountId } = await as(sponsor).members.add({
      purpose: "Testing",
      email: "late@example.com",
      seat: "standard",
      payer: "sponsor",
    });
    const [bill] = await billsOf(accountId);
    await db.update(bills).set({ status: "charging" }).where(eq(bills.id, bill!.id));
    await as(sponsor).members.end({ accountId, how: "remove" });
    await inTransaction(context(sponsor), (scope) => settleBill(scope, bill!));
    expect((await billsOf(accountId))[0]!.status).toBe("paid");
    expect((await seatOf(accountId)).status).toBe("removed");
    expect(await tasksOf(accountId)).toEqual([]);
  });
});

describe("teams and payers", () => {
  test("between sponsors, only the other one can accept a move", async () => {
    const [from, to] = [await person("sponsor"), await person("sponsor")];
    const accountId = await member(from);
    const { teamId: toTeamId } = await teamOf(await member(to));
    expect((await as(from).members.move({ accountId, toTeamId })).status).toBe("asked");
    const [move] = await db.select().from(teamMoves).where(eq(teamMoves.accountId, accountId));
    const answer = { moveId: move!.id, accept: true };
    await expect(as(from).members.answerMove(answer)).rejects.toThrow("other sponsor");
    await expect(as(await person("sponsor")).members.answerMove(answer)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await as(to).members.answerMove(answer);
    expect(await teamOf(accountId)).toMatchObject({ teamId: toTeamId, payerId: to.personId });
  });

  test("an operator moves someone at once, and self-payers keep paying", async () => {
    const who = await person("member");
    const accountId = await member(await person("sponsor"), { who, payer: "member" });
    const { teamId: toTeamId } = await teamOf(await member(await person("sponsor")));
    expect((await as(await person("operator")).members.move({ accountId, toTeamId })).status).toBe(
      "done",
    );
    expect(await teamOf(accountId)).toMatchObject({ teamId: toTeamId, payerId: who.personId });
  });

  test("a new payer gets the open bill, and nobody can use someone else's HCB source", async () => {
    const [sponsor, who] = [await person("sponsor"), await person("member")];
    const accountId = await member(sponsor, { who });
    await as(sponsor).members.changeSeat({ accountId, seat: "premium" });
    const [source] = await db
      .insert(fundingSources)
      .values({ personId: sponsor.personId, hcbOrgId: "org_sample", label: "Sample", rank: 1 })
      .returning();
    const sourceId = source!.id;
    await expect(
      as(sponsor).members.setPayer({ accountId, payer: "member", sourceId }),
    ).rejects.toThrow("belongs to someone else");
    await as(sponsor, "2027-01-10").members.setPayer({ accountId, payer: "member" });
    expect((await billsOf(accountId)).at(-1)).toMatchObject({
      payerId: who.personId,
      billedOn: "2027-01-10",
    });
    // They may keep paying, but cannot hand the bill back to the sponsor.
    await expect(as(who).members.setPayer({ accountId, payer: "sponsor" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await as(sponsor).members.setPayer({ accountId, payer: "sponsor", sourceId });
    expect(await teamOf(accountId)).toMatchObject({
      payerId: sponsor.personId,
      fundingOverrideId: sourceId,
    });
  });
});

describe("admin actions", () => {
  test("an operator can start before payment, and the later payment adds no second task", async () => {
    const [sponsor, operator] = [await person("sponsor"), await person("operator")];
    const { accountId } = await as(sponsor).members.add({
      purpose: "Testing",
      email: "rush@example.com",
      seat: "standard",
      payer: "sponsor",
    });
    const [bill] = await billsOf(accountId);
    await expect(as(sponsor).admin.openTaskEarly({ billId: bill!.id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await as(operator).admin.openTaskEarly({ billId: bill!.id });
    expect((await billsOf(accountId))[0]!.status).toBe("open");
    await pay(sponsor, accountId);
    expect(await tasksOf(accountId)).toHaveLength(1);
  });

  test("a refund needs an operator who is not the one being paid", async () => {
    const [operator, other] = [await person("operator"), await person("operator")];
    const accountId = await member(operator);
    const [bill] = await billsOf(accountId);
    const [refund] = await db
      .insert(refunds)
      .values({ billId: bill!.id, amountCents: 100, reason: "not_renewing" })
      .returning();
    const input = { refundId: refund!.id };
    await expect(as(await person("sponsor")).admin.approveRefund(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(as(operator).admin.approveRefund(input)).rejects.toThrow("Someone else");
    const results = await Promise.allSettled([
      as(other).admin.approveRefund(input),
      as(other).admin.approveRefund(input),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const sent = await db
      .select()
      .from(outbox)
      .where(eq(outbox.dedupeKey, `refund:${refund!.id}`));
    expect(sent).toMatchObject([{ channel: "hcb", dryRun: true, sentAt: null }]);
  });

  test("only an owner changes prices, and new bills use them", async () => {
    const owner = await person("owner");
    const input = { standard: 3100, premium: 6200 };
    await expect(as(await person("operator")).admin.setPrices(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(as(owner).admin.setPrices({ standard: 5, premium: 5 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await as(owner).admin.setPrices(input);
    const added = await as(owner).members.add({
      purpose: "Testing",
      email: "priced@example.com",
      seat: "standard",
      payer: "sponsor",
    });
    expect(added.cents).toBe(1700);
    await as(owner).admin.setPrices({ standard: 800, premium: 4000 });
  });
});

describe("what the database refuses", () => {
  test("changing or deleting the audit log", async () => {
    const row = eq(auditLog.action, "member.add");
    expect(await db.$count(auditLog, row)).toBeGreaterThan(0);
    const refused = async (work: Promise<unknown>) =>
      expect(
        await work.then(
          () => "allowed",
          (e: Error) => String(e.cause),
        ),
      ).toContain("audit log cannot be changed");
    await refused(db.update(auditLog).set({ action: "x" }).where(row).execute());
    await refused(db.delete(auditLog).where(row).execute());
  });

  test("a bill in two transfers that have not settled", async () => {
    const sponsor = await person("sponsor");
    const [bill] = await billsOf(await member(sponsor));
    const [source] = await db
      .insert(fundingSources)
      .values({ personId: sponsor.personId, hcbOrgId: "org_two", label: "Sample" })
      .returning();
    const cycle = await db.transaction((tx) => currentCycle(tx, TODAY));
    const batch = async (settled: boolean) => {
      const [row] = await db
        .insert(paymentBatches)
        .values({
          cycleId: cycle.id,
          sourceId: source!.id,
          kind: "renewal",
          role: "first",
          amountCents: 1,
          status: "pending",
        })
        .returning();
      await db.insert(paymentBatchBills).values({ batchId: row!.id, billId: bill!.id, settled });
    };
    await batch(true);
    await batch(false);
    await expect(batch(false)).rejects.toThrow();
  });

  test("marking a dry run as sent", async () => {
    await expect(db.update(outbox).set({ sentAt: new Date() }).execute()).rejects.toThrow();
  });
});

test("nothing was sent, and every change was written down", async () => {
  expect(await db.$count(outbox)).toBeGreaterThan(0);
  expect(await db.$count(outbox, sql`not dry_run or sent_at is not null`)).toBe(0);
  const actions = await db.selectDistinct({ action: auditLog.action }).from(auditLog);
  expect(actions.map((a) => a.action).toSorted()).toEqual([
    "bill.override",
    "member.add",
    "member.move",
    "member.payer",
    "member.remove",
    "member.suspend",
    "move.ask",
    "prices.change",
    "refund.approve",
    "seat.accepted",
    "seat.ask",
    "seat.change",
  ]);
});

test("the dry-run provider changes nothing and claims nothing", async () => {
  const provider = new DryRunProvider();
  const task = {} as Parameters<typeof provider.apply>[0];
  expect(await provider.listMembers()).toEqual([]);
  expect(await provider.apply(task)).toBe("needs_operator");
  expect(await provider.verify(task)).toBe("unknown");
});

// Last, because it fills every seat.
test("ten people racing for the 150th seat: one gets it, and the rest hear why", async () => {
  const sponsor = await person("sponsor");
  const leaving = await member(sponsor);
  await as(sponsor).members.end({ accountId: leaving, how: "suspend" });
  const taken = await db.$count(
    claudeAccounts,
    sql`status in ('awaiting_payment', 'queued', 'invited', 'active') or id in (select account_id from seat_tasks where status = 'open' and action in ('suspend', 'remove'))`,
  );
  await db.insert(claudeAccounts).values(
    Array.from({ length: 149 - taken }, (_, i) => ({
      personId: sponsor.personId,
      claudeEmail: `fill${i}@example.com`,
      status: "active" as const,
      seat: "standard" as const,
    })),
  );
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, i) =>
      as(sponsor).members.add({
        purpose: "Testing",
        email: `race${i}@example.com`,
        seat: "standard",
        payer: "sponsor",
      }),
    ),
  );
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  for (const r of results)
    if (r.status === "rejected") expect(String(r.reason)).toContain("All 150 seats are taken");
});
