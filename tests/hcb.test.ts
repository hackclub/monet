import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq, like, sql } from "drizzle-orm";

import { copy } from "../src/lib/copy";
import type { Role } from "../src/lib/roles";
import { currentCycle, jobScope } from "../src/server/actions/core";
import { startCharge } from "../src/server/actions/payments";
import { syncHcb } from "../src/server/actions/sync";
import { createCaller } from "../src/server/api/root";
import type { Viewer } from "../src/server/api/trpc";
import type { Db } from "../src/server/db";
import {
  bills,
  claudeAccounts,
  donations,
  fundingSources,
  hcbConnections,
  memberships,
  monthlyDonations,
  outbox,
  paymentAttempts,
  paymentBatches,
  people,
  pretendDonations,
  pretendMembers,
  pretendOrganizations,
  pretendTransfers,
  refunds,
  seatTasks,
} from "../src/server/db/schema";
import { HcbRefusedError, HcbSignedOutError } from "../src/server/hcb/client";
import { accessToken } from "../src/server/hcb/connections";
import { finishConnect, startConnect } from "../src/server/hcb/oauth";
import { PRETEND_CLEARINGHOUSE, pretendCode, PretendHcb } from "../src/server/hcb/pretend";
import { DonationsUnreadError, runDaily, runSync } from "../src/server/jobs";
import { PretendTable } from "../src/server/email";
import { deliverMessages, PretendSlack, type Slack } from "../src/server/slack";
import { createDatabase } from "./database";

const TODAY = "2027-01-05";
const ORIGIN = "http://localhost:3000";
let database: Awaited<ReturnType<typeof createDatabase>>;
let db: Db;
let hcb: TestHcb;
let robin: Viewer;
let op: Viewer;

/** The pretend HCB, with ways for things to go wrong. */
class TestHcb extends PretendHcb {
  calls = 0;
  /** "lost": it happened but no answer came. "never": it did not happen and no answer came. */
  trouble: "lost" | "never" | "refused" | "signed_out" | null = null;
  override async createTransfer(...input: Parameters<PretendHcb["createTransfer"]>) {
    this.calls++;
    const trouble = this.trouble;
    this.trouble = null;
    if (trouble === "never") throw new Error("timeout");
    if (trouble === "refused") throw new HcbRefusedError("no");
    if (trouble === "signed_out") throw new HcbSignedOutError("invalid_auth");
    const transfer = await super.createTransfer(...input);
    if (trouble === "lost") throw new Error("timeout");
    return transfer;
  }
}

beforeAll(async () => {
  database = await createDatabase("hcb");
  db = database.db;
});
afterAll(() => database?.drop());

const as = (viewer: Viewer, today = TODAY) => createCaller({ viewer, db, today, via: "web" });
async function person(name: string, role: Role): Promise<Viewer> {
  const [row] = await db
    .insert(people)
    .values({ name, role, hcaId: `ident!${name}`, slackId: `U${name}` })
    .returning();
  return { id: name, personId: row!.id, name, role };
}
/** Goes through the same steps as a browser. */
async function connect(viewer: Viewer) {
  const { url, cookie } = startConnect(hcb, viewer.personId);
  const asked = new URL(url, ORIGIN).searchParams;
  const { code } = await as(viewer).pretend.authorize({ challenge: asked.get("code_challenge")! });
  const answer = new URLSearchParams({ state: asked.get("state")!, code });
  return finishConnect({ db, viewer, today: TODAY, via: "web" }, hcb, cookie, answer);
}
const sync = () => syncHcb({ db, hcb, today: TODAY });
const job = (today = TODAY, slack: Slack = new PretendSlack()) => ({
  db,
  hcb,
  slack,
  table: new PretendTable(),
  origin: ORIGIN,
  today,
});

beforeEach(async () => {
  await database.truncate();
  hcb = new TestHcb(db, ORIGIN);
  robin = await person("Robin", "sponsor");
  op = await person("Op", "operator");
});

/** A bill Robin owes, with a charge for it ready to send. */
async function charge() {
  expect(await connect(robin)).toBe("connected");
  const [organization] = await as(robin).hcb.organizations();
  await as(robin).hcb.addSource({ organizationId: organization!.id });
  const { bill, accountId } = await owed();
  const [source] = await db.select().from(fundingSources);
  const batch = await db.transaction(async (tx) => {
    const scope = jobScope(tx, TODAY);
    const cycle = await currentCycle(tx, TODAY);
    return startCharge(scope, cycle.id, {
      sourceId: source!.id,
      kind: "new_seat",
      role: "first",
      cents: bill.amountCents,
      billIds: [bill.id],
    });
  });
  return { bill, accountId, batch, source: source! };
}
async function owed() {
  const { accountId } = await as(robin).members.add({
    email: "kit@example.org",
    name: "Kit",
    purpose: "Testing",
    seat: "standard",
    payer: "sponsor",
  });
  const [bill] = await db.select().from(bills).where(eq(bills.accountId, accountId));
  return { bill: bill!, accountId };
}
const billNow = async (id: string) => (await db.select().from(bills).where(eq(bills.id, id)))[0]!;
const batchNow = async () => (await db.select().from(paymentBatches))[0]!;
const balance = async (id: string) =>
  (await db.select().from(pretendOrganizations).where(eq(pretendOrganizations.id, id)))[0]!
    .balanceCents;
/** Long enough ago that a transfer with no answer would have shown up. */
const longAgo = () =>
  db.update(paymentAttempts).set({ sentAt: sql`${paymentAttempts.sentAt} - interval '1 hour'` });

describe("sending a charge", () => {
  test("it is not paid until HCB has reviewed it, and then the seat goes to the queue", async () => {
    const { bill, source } = await charge();
    expect(await sync()).toMatchObject({ sent: 1, settled: 0 });
    expect(await batchNow()).toMatchObject({ status: "pending" });
    expect(await billNow(bill.id)).toMatchObject({ status: "charging" });
    expect(await db.$count(seatTasks)).toBe(0);
    expect(await sync()).toMatchObject({ sent: 0, settled: 1 });
    expect(await billNow(bill.id)).toMatchObject({ status: "paid" });
    expect(await db.$count(seatTasks)).toBe(1);
    expect(await sync()).toMatchObject({ sent: 0, settled: 0 });
    expect(hcb.calls).toBe(1);
    expect(await balance(source.hcbOrgId)).toBe(50_000 - bill.amountCents);
    const [transfer] = await db.select().from(pretendTransfers);
    expect(transfer!.name).toMatch(/^Claude seats CM-\d+$/);
  });

  test("with no answer, it is found in HCB instead of sent again", async () => {
    const { bill } = await charge();
    hcb.trouble = "lost";
    await sync();
    expect(await batchNow()).toMatchObject({ status: "unknown" });
    expect(await billNow(bill.id)).toMatchObject({ status: "charging" });
    await longAgo();
    await sync();
    await sync();
    expect(await billNow(bill.id)).toMatchObject({ status: "paid" });
    expect([hcb.calls, await db.$count(pretendTransfers)]).toEqual([1, 1]);
  });

  test("one that never arrived is sent again, but only after a wait", async () => {
    const { bill } = await charge();
    hcb.trouble = "never";
    await sync();
    await sync();
    expect(hcb.calls).toBe(1);
    await longAgo();
    await sync();
    await sync();
    expect(hcb.calls).toBe(2);
    expect(await db.$count(pretendTransfers)).toBe(1);
    expect(await billNow(bill.id)).toMatchObject({ status: "paid" });
  });

  test("a crash right after sending does not send it twice", async () => {
    const { batch, source, bill } = await charge();
    // What is left behind: marked as sent, the transfer exists, and no answer was written down.
    await db.update(paymentAttempts).set({ sentAt: new Date(Date.now() - 3_600_000) });
    const token = await accessToken(db, hcb, robin.personId, TODAY);
    await hcb.createTransfer(token!, {
      fromId: source.hcbOrgId,
      toId: PRETEND_CLEARINGHOUSE,
      cents: batch.amountCents,
      name: `Claude seats ${batch.code}`,
    });
    await sync();
    await sync();
    expect(hcb.calls).toBe(1);
    expect(await billNow(bill.id)).toMatchObject({ status: "paid" });
  });

  test("two runs at once send it once", async () => {
    await charge();
    await Promise.all([sync(), sync(), sync()]);
    expect(hcb.calls).toBe(1);
  });

  test("when HCB says no, or rejects it later, the bill is open again", async () => {
    const { bill } = await charge();
    hcb.trouble = "refused";
    await sync();
    expect(await batchNow()).toMatchObject({ status: "failed" });
    expect(await billNow(bill.id)).toMatchObject({ status: "open" });

    await database.truncate();
    robin = await person("Robin", "sponsor");
    const second = await charge();
    await sync();
    await db.update(pretendTransfers).set({ status: "rejected" });
    await sync();
    expect(await billNow(second.bill.id)).toMatchObject({ status: "open" });
  });

  test("an organization without enough money fails the charge", async () => {
    const { bill } = await charge();
    await db.update(pretendOrganizations).set({ balanceCents: 0 });
    await sync();
    expect(await billNow(bill.id)).toMatchObject({ status: "open" });
    expect(await db.$count(pretendTransfers)).toBe(0);
  });

  test("a login HCB stops taking fails the charge, and the person is told once", async () => {
    const { bill } = await charge();
    hcb.trouble = "signed_out";
    await sync();
    expect(await billNow(bill.id)).toMatchObject({ status: "open" });
    expect(await as(robin).pages.billing()).toMatchObject({ hcb: "broken" });
    await sync();
    const told = eq(sql`${outbox.payload}->>'notice'`, "hcb_signed_out");
    expect(await db.$count(outbox, told)).toBe(1);
    expect(await connect(robin)).toBe("connected");
    expect(await as(robin).pages.billing()).toMatchObject({ hcb: "connected" });
  });

  test("a sent transfer waits when its sender has disconnected", async () => {
    const { bill } = await charge();
    hcb.trouble = "lost";
    await sync();
    await as(robin).hcb.disconnect();
    await longAgo();
    await sync();
    expect(await billNow(bill.id)).toMatchObject({ status: "charging" });
    expect(hcb.calls).toBe(1);
    await connect(robin);
    await sync();
    await sync();
    expect(await billNow(bill.id)).toMatchObject({ status: "paid" });
  });
});

describe("refunds", () => {
  async function refundWaiting() {
    const made = await charge();
    await sync();
    await sync();
    const [refund] = await db
      .insert(refunds)
      .values({ billId: made.bill.id, amountCents: 100, reason: "never_delivered" })
      .returning();
    return { ...made, refundId: refund!.id };
  }
  const refundNow = async () => (await db.select().from(refunds))[0]!;

  test("it goes back to the organization that paid, with the approver's login", async () => {
    const { refundId, source } = await refundWaiting();
    await expect(as(op).admin.approveRefund({ refundId })).rejects.toThrow(
      copy.errors.cannotSendRefund,
    );
    await connect(op);
    const before = await balance(source.hcbOrgId);
    const approve = () => as(op).admin.approveRefund({ refundId });
    const results = await Promise.allSettled([approve(), approve()]);
    expect(results.filter((r) => r.status === "fulfilled")).toMatchObject([
      { value: { status: "sending" } },
    ]);
    const written = like(outbox.dedupeKey, `refund:${refundId}:%`);
    expect(await db.select().from(outbox).where(written)).toMatchObject([
      { channel: "hcb", dryRun: true, sentAt: null },
    ]);
    await sync();
    expect(await refundNow()).toMatchObject({ status: "sending" });
    await sync();
    expect(await refundNow()).toMatchObject({ status: "sent" });
    expect(await balance(source.hcbOrgId)).toBe(before + 100);
    const sent = await db.select().from(pretendTransfers);
    expect(sent.find((t) => t.toId === source.hcbOrgId)).toMatchObject({
      fromId: PRETEND_CLEARINGHOUSE,
      requestedBy: op.personId,
      cents: 100,
    });
  });

  test("one HCB turns down waits for approval again, and can be approved again", async () => {
    const { refundId } = await refundWaiting();
    await connect(op);
    await as(op).admin.approveRefund({ refundId });
    hcb.trouble = "refused";
    await sync();
    expect(await refundNow()).toMatchObject({ status: "waiting", approvedById: null });
    expect((await as(op).pages.queue()).refunds[0]).toMatchObject({ refused: true, byHand: false });
    await as(op).admin.approveRefund({ refundId });
    await sync();
    await sync();
    expect(await refundNow()).toMatchObject({ status: "sent" });
  });

  test("a bill paid by card is only marked as refunded", async () => {
    const { bill } = await owed();
    await db.update(bills).set({ status: "paid" });
    const [refund] = await db
      .insert(refunds)
      .values({ billId: bill.id, amountCents: 100, reason: "never_delivered" })
      .returning();
    expect((await as(op).pages.queue()).refunds[0]).toMatchObject({ byHand: true });
    const done = await as(op).admin.approveRefund({ refundId: refund!.id });
    expect(done.status).toBe("sent");
    await sync();
    expect(hcb.calls).toBe(0);
  });
});

describe("donations", () => {
  const donate = (code: string, cents: number, more: { donorId?: string; refunded?: true } = {}) =>
    db.insert(pretendDonations).values({
      donorName: `Someone [${code}]`,
      message: "",
      cents,
      donatedOn: TODAY,
      ...more,
    });

  test("one with a bill's code pays that bill once", async () => {
    await connect(op);
    const { bill } = await owed();
    const link = (await as(robin).pages.billing()).bills[0]!.payLink!;
    const params = new URL(link).searchParams;
    await as(robin).pretend.donate({
      name: params.get("name")!,
      message: params.get("message")!,
      cents: Number(params.get("amount")),
      monthly: false,
    });
    expect(await sync()).toMatchObject({ donations: 1 });
    expect(await billNow(bill.id)).toMatchObject({ status: "paid" });
    expect(await db.$count(seatTasks)).toBe(1);
    expect(await sync()).toMatchObject({ donations: 0 });
    expect((await as(op).pages.queue()).donations).toEqual([]);
  });

  test("too little, a second one, or an unknown code waits for an admin", async () => {
    await connect(op);
    const { bill } = await owed();
    await donate(bill.code, bill.amountCents - 1);
    await donate("CM-999999", 500);
    await donate(bill.code, bill.amountCents, { refunded: true });
    await db
      .insert(pretendDonations)
      .values({ donorName: "A stranger", message: "Hi", cents: 900, donatedOn: TODAY });
    expect(await sync()).toMatchObject({ donations: 2 });
    expect(await billNow(bill.id)).toMatchObject({ status: "open" });
    const listed = (await as(op).pages.queue()).donations;
    expect(listed).toHaveLength(2);
    await expect(
      as(robin).admin.closeDonation({ hcbDonationId: listed[0]!.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await as(op).admin.closeDonation({ hcbDonationId: listed[0]!.id });
    expect((await as(op).pages.queue()).donations).toHaveLength(1);
  });

  test("a monthly one starts from its link and is known by its donor afterwards", async () => {
    await connect(op);
    await as(robin).members.add({
      email: "robin@example.org",
      seat: "standard",
      payer: "sponsor",
      self: true,
    });
    const [account] = await db.select().from(claudeAccounts);
    await db.update(claudeAccounts).set({ status: "active", seat: "standard" });
    await db.update(bills).set({ status: "canceled" });
    await as(robin).members.setPlan({ accountId: account!.id, how: "donation" });
    const own = async () => (await as(robin).pages.overview()).seats[0]!;
    const params = new URL((await own()).donationLink!).searchParams;
    expect(params.get("monthly")).toBe("true");
    await as(robin).pretend.donate({
      name: params.get("name")!,
      message: "",
      cents: Number(params.get("amount")),
      monthly: true,
    });
    await sync();
    expect(await own()).toMatchObject({ donation: "active", donationLink: null });
    const [saved] = await db.select().from(donations);
    expect(saved).toMatchObject({ amountCents: 800, monthlyId: expect.any(String) });
  });

  test("billing stops when nobody can read donations and someone gives monthly", async () => {
    const { accountId } = await owed();
    await runDaily(job());
    const asked = eq(sql`${outbox.payload}->>'notice'`, "donations_unread");
    expect(await db.$count(outbox, asked)).toBe(1);
    await db.insert(monthlyDonations).values({
      accountId,
      payerId: robin.personId,
      amountCents: 800,
      status: "waiting",
    });
    await expect(runDaily(job("2027-01-12"))).rejects.toThrow(DonationsUnreadError);
    await connect(op);
    expect(await runDaily(job("2027-01-12"))).toMatchObject({ before: { donations: 0 } });
  });
});

describe("connecting HCB", () => {
  test("tokens are encrypted, and only your own organizations can be added", async () => {
    await expect(as(robin).hcb.organizations()).rejects.toThrow(copy.errors.connectFirst);
    await connect(robin);
    await connect(op);
    const [row] = await db.select().from(hcbConnections);
    expect(JSON.stringify(row)).not.toContain("pretend.");
    expect(JSON.stringify(row)).not.toContain("pretend-refresh");
    const theirs = (await as(op).hcb.organizations())[0]!.id;
    for (const organizationId of [theirs, PRETEND_CLEARINGHOUSE])
      await expect(as(robin).hcb.addSource({ organizationId })).rejects.toThrow(
        copy.errors.notTheirSource,
      );
    const [first, second] = await as(robin).hcb.organizations();
    await as(robin).hcb.addSource({ organizationId: first!.id });
    await as(robin).hcb.addSource({ organizationId: second!.id });
    expect((await as(robin).pages.billing()).sources.map((s) => s.rank)).toEqual([1, 2]);
    expect(await as(robin).hcb.organizations()).toEqual([]);
  });

  test("an old login is renewed on its own", async () => {
    await connect(robin);
    await db.update(hcbConnections).set({ expiresAt: new Date() });
    expect(await accessToken(db, hcb, robin.personId, TODAY)).toStartWith("pretend.");
    const [row] = await db.select().from(hcbConnections);
    expect(row!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 3_600_000);
  });

  test("the answer only counts in the browser and account that asked", async () => {
    const { url, cookie } = startConnect(hcb, robin.personId);
    const asked = new URL(url, ORIGIN).searchParams;
    const state = asked.get("state")!;
    const code = pretendCode(robin.personId, asked.get("code_challenge")!);
    const finish = (viewer: Viewer, kept: string | undefined, params: Record<string, string>) =>
      finishConnect(
        { db, viewer, today: TODAY, via: "web" },
        hcb,
        kept,
        new URLSearchParams(params),
      );
    expect(await finish(robin, undefined, { state, code })).toBe("failed");
    expect(await finish(robin, "not json", { state, code })).toBe("failed");
    expect(await finish(robin, cookie, { state: "other", code })).toBe("failed");
    expect(await finish(op, cookie, { state, code })).toBe("failed");
    const forged = code.replace(robin.personId, op.personId);
    expect(await finish(robin, cookie, { state, code: forged })).toBe("failed");
    expect(await finish(robin, cookie, { state, error: "access_denied" })).toBe("denied");
    expect(await db.$count(hcbConnections)).toBe(0);
    expect(await finish(robin, cookie, { state, code })).toBe("connected");
  });

  test("someone who disconnects is not charged", async () => {
    const { source } = await charge();
    await as(robin).hcb.disconnect();
    expect(await as(robin).pages.billing()).toMatchObject({
      hcb: "none",
      sources: [{ id: source.id }],
    });
    // The charge was written down but never sent, so it fails instead of waiting forever.
    await sync();
    expect(await batchNow()).toMatchObject({ status: "failed" });
    expect(hcb.calls).toBe(0);
  });

  test("only admins are put on the pretend clearinghouse's team", async () => {
    await connect(robin);
    await connect(op);
    const onTeam = await db
      .select()
      .from(pretendMembers)
      .where(eq(pretendMembers.organizationId, PRETEND_CLEARINGHOUSE));
    expect(onTeam.map((row) => row.userId)).toEqual([op.personId]);
  });
});

describe("setup links", () => {
  test("a seat and what is owed for it move to the person who opens the link", async () => {
    const { accountId } = await as(robin).members.add({
      email: "kit@example.org",
      name: "Kit",
      purpose: "Testing",
      seat: "standard",
      payer: "member",
    });
    const seat = async () => (await as(robin).pages.team()).seats[0]!;
    expect(await seat()).toMatchObject({ linked: false });
    const kit = await person("Kit Real", "member");
    await expect(as(kit).setup.makeLink({ accountId })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const tokenOf = async () =>
      (await as(robin).setup.makeLink({ accountId })).path.replace("/join/", "");
    const old = await tokenOf();
    const token = await tokenOf();
    await expect(as(kit).setup.claim({ token: old })).rejects.toThrow(copy.errors.badLink);
    await expect(as(robin).setup.claim({ token })).rejects.toThrow(copy.errors.badLink);
    await as(kit).setup.claim({ token });
    expect(await seat()).toMatchObject({ linked: true, personId: kit.personId });
    expect((await as(kit).pages.billing()).bills).toHaveLength(1);
    expect((await db.select().from(memberships))[0]).toMatchObject({ payerId: kit.personId });
    await expect(as(op).setup.claim({ token })).rejects.toThrow(copy.errors.badLink);
    await expect(as(robin).setup.makeLink({ accountId })).rejects.toThrow(
      copy.errors.alreadyLinked,
    );
  });

  test("a link stops working after two weeks", async () => {
    const { accountId } = await owed();
    const { path } = await as(robin).setup.makeLink({ accountId });
    await db.update(claudeAccounts).set({ setupExpiresAt: new Date(Date.now() - 1000) });
    const kit = await person("Kit Real", "member");
    await expect(as(kit).setup.claim({ token: path.replace("/join/", "") })).rejects.toThrow(
      copy.errors.badLink,
    );
  });
});

describe("messages", () => {
  test("each goes to Slack once, in words, and the dry run never counts as sent", async () => {
    const { bill } = await owed();
    const slack = new PretendSlack();
    await Promise.all([deliverMessages(db, slack, ORIGIN), deliverMessages(db, slack, ORIGIN)]);
    await deliverMessages(db, slack, ORIGIN);
    expect(slack.messages).toHaveLength(1);
    expect(slack.messages[0]!.slackId).toBe("URobin");
    expect(slack.messages[0]!.text).toContain(bill.code);
    expect(slack.messages[0]!.text).toEndWith(`${ORIGIN}/billing`);
    const rows = await db.select().from(outbox).where(eq(outbox.channel, "slack"));
    expect(rows.map((row) => [row.sentAt, row.dryRun])).toEqual([[null, true]]);
  });

  test("a live Slack never sends what was written during the dry run", async () => {
    await owed();
    const slack = Object.assign(new PretendSlack(), { live: true });
    await deliverMessages(db, slack, ORIGIN);
    expect(slack.messages).toEqual([]);
  });

  test("someone without a Slack account does not stop the others", async () => {
    await owed();
    await db.update(people).set({ slackId: null }).where(eq(people.id, robin.personId));
    expect(await runSync(job())).toMatchObject({ messages: 0, noSlack: 1 });
  });

  test("admins hear once a day about a change that waits too long", async () => {
    const { accountId } = await owed();
    await db.insert(seatTasks).values({
      accountId,
      action: "invite",
      toSeat: "standard",
      dueOn: TODAY,
      createdAt: new Date(Date.now() - 2 * 86_400_000),
    });
    const slack = new PretendSlack();
    await runDaily(job(TODAY, slack));
    await runDaily(job(TODAY, slack));
    const heard = slack.messages.filter((m) => m.text.includes("waited for more than a day"));
    expect(heard.map((m) => m.slackId)).toEqual(["UOp"]);
  });
});

test("an operator enters Claude's invoice", async () => {
  await expect(as(robin).admin.setInvoice({ cents: 1 })).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await as(op).admin.setInvoice({ cents: 12_345 });
  expect((await as(op).pages.admin()).money.invoice).toBe(12_345);
});
