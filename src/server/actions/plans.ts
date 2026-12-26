import { and, asc, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { TRPCError } from "@trpc/server";

import { seatAtRenewal } from "~/lib/billing/bills";
import { addMonths, cycleOn } from "~/lib/billing/calendar";
import {
  centsNotUsed,
  coverageOf,
  covers,
  donationCode,
  type Coverage,
  type PlanMonths,
} from "~/lib/billing/plans";
import type { Refund } from "~/lib/billing/refunds";
import type { Db } from "~/server/db";
import { bills, cycles, donations, monthlyDonations, refunds } from "~/server/db/schema";
import {
  audit,
  currentCycle,
  enqueue,
  inTransaction,
  lockAccount,
  readPrices,
  refuse,
  type ActionContext,
  type Scope,
  type Tx,
} from "./core";

type Bill = typeof bills.$inferSelect;

const isPaidPlan = and(
  eq(bills.kind, "plan"),
  eq(bills.status, "paid"),
  isNotNull(bills.coversFrom),
);

/** Every paid plan, with how far it still reaches. */
export async function readPlans(tx: Tx | Db, accountIds?: string[]): Promise<Coverage[]> {
  const where = and(isPaidPlan, accountIds && inArray(bills.accountId, accountIds));
  const [plans, sentBack] = await Promise.all([
    tx.select().from(bills).where(where),
    tx
      .select({ refund: refunds })
      .from(refunds)
      .innerJoin(bills, eq(bills.id, refunds.billId))
      .where(where),
  ]);
  const all: Refund[] = sentBack.map(({ refund }) => ({ ...refund, cents: refund.amountCents }));
  return plans.map(({ id, accountId, seat, amountCents: cents, months, coversFrom }) =>
    coverageOf({ id, accountId, seat, cents, months: months!, coversFrom: coversFrom! }, all),
  );
}

/** The plan that still pays for a renewal to come, if there is one. */
export const runningPlan = async ({ tx, today }: Scope, accountId: string) =>
  (await readPlans(tx, [accountId])).find((plan) => plan.until > today);

/**
 * Calls off a plan nobody paid for, and a monthly donation. Used when the seat, or who pays for it,
 * changes. HCB keeps taking a monthly donation until the donor stops it there.
 */
export async function dropPlans({ tx }: Scope, accountId: string) {
  const dropped = await tx
    .update(bills)
    .set({ status: "canceled" })
    .where(and(eq(bills.accountId, accountId), eq(bills.kind, "plan"), eq(bills.status, "open")))
    .returning({ code: bills.code });
  const ended = await tx
    .update(monthlyDonations)
    .set({ status: "ended" })
    .where(and(eq(monthlyDonations.accountId, accountId), ne(monthlyDonations.status, "ended")))
    .returning({ code: monthlyDonations.code });
  return [...dropped, ...ended].map((row) => row.code);
}

/** Works out which renewal a plan starts with, once it is paid. */
export async function startPlan({ tx, today }: Scope, plan: Bill) {
  const next = await firstUnpaidRenewal(tx, plan.accountId, today, []);
  await tx.update(bills).set({ coversFrom: next }).where(eq(bills.id, plan.id));
  // A bill already out for that renewal is not owed any more, except for a bigger seat.
  const [out] = await tx
    .select({ bill: bills })
    .from(bills)
    .innerJoin(cycles, eq(cycles.id, bills.cycleId))
    .where(
      and(
        eq(bills.accountId, plan.accountId),
        eq(bills.kind, "renewal"),
        eq(bills.status, "open"),
        eq(cycles.renewsOn, next),
      ),
    );
  if (!out) return;
  const left = out.bill.amountCents - (await readPrices(tx))[plan.seat];
  await tx
    .update(bills)
    .set(left > 0 ? { amountCents: left } : { status: "canceled" })
    .where(eq(bills.id, out.bill.id));
}

/** The next renewal with no money for it yet, paid or on its way. */
async function firstUnpaidRenewal(tx: Tx, accountId: string, today: string, plans: Coverage[]) {
  const settled = await tx
    .select({ renewsOn: cycles.renewsOn })
    .from(bills)
    .innerJoin(cycles, eq(cycles.id, bills.cycleId))
    .where(
      and(
        eq(bills.accountId, accountId),
        eq(bills.kind, "renewal"),
        inArray(bills.status, ["paid", "charging"]),
      ),
    );
  const taken = new Set(settled.map((row) => row.renewsOn));
  let { renewsOn } = cycleOn(today);
  while (taken.has(renewsOn) || plans.some((plan) => covers(plan, renewsOn)))
    renewsOn = addMonths(renewsOn, 1);
  return renewsOn;
}

export type PayHow = "each_month" | "donation" | PlanMonths;

/** How the payer settles one seat: a bill each month, months ahead, or a monthly donation. */
export function setPlan(ctx: ActionContext, input: { accountId: string; how: PayHow }) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer, today } = scope;
    const { how } = input;
    const { account, membership } = await lockAccount(scope, input.accountId);
    // Nobody else can commit someone to months of payments, not even an operator.
    if (membership?.payerId !== viewer.personId) throw new TRPCError({ code: "FORBIDDEN" });
    const seat = seatAtRenewal({ ...account, payerId: membership.payerId });
    if (!seat) return refuse("noActiveSeat");
    const moving = await tx
      .select()
      .from(bills)
      .where(
        and(
          eq(bills.accountId, account.id),
          inArray(bills.kind, ["plan", "upgrade"]),
          inArray(bills.status, ["open", "charging"]),
        ),
      );
    if (moving.some((bill) => bill.kind === "plan" && bill.status === "charging"))
      refuse("planBeingPaid");
    if (await runningPlan(scope, account.id)) refuse("planRunning");
    if (how !== "each_month" && moving.some((bill) => bill.kind === "upgrade"))
      refuse("upgradeFirst");
    // HCB allows one monthly donation for each donor, so it can only be for their own seat.
    if (how === "donation" && account.personId !== viewer.personId) refuse("onlyOwnDonation");

    const dropped = await dropPlans(scope, account.id);
    const cents = (await readPrices(tx))[seat];
    let code: string | undefined;
    if (how === "donation") {
      const [monthly] = await tx
        .insert(monthlyDonations)
        .values({ accountId: account.id, payerId: viewer.personId, amountCents: cents })
        .returning();
      code = monthly!.code;
    } else if (how !== "each_month") {
      const [bill] = await tx
        .insert(bills)
        .values({
          cycleId: (await currentCycle(tx, today)).id,
          accountId: account.id,
          payerId: viewer.personId,
          kind: "plan",
          months: how,
          seat,
          amountCents: cents * how,
          billedOn: today,
        })
        .returning();
      code = bill!.code;
      await enqueue(tx, {
        channel: "slack",
        key: `bill:${bill!.id}`,
        payload: { to: viewer.personId, notice: "bill", code, cents: bill!.amountCents },
      });
    }
    await audit(scope, {
      action: "plan.change",
      target: account.id,
      before: { dropped },
      after: { how, seat, code },
    });
    return { how };
  });
}

/** Money for months that will not be used, once someone's seat has ended. */
export async function proposePlanRefunds({ tx, today }: Scope, holders: ReadonlySet<string>) {
  let changed = 0;
  for (const plan of await readPlans(tx)) {
    const waiting = and(eq(refunds.billId, plan.id), eq(refunds.status, "waiting"));
    if (holders.has(plan.accountId)) {
      // They came back before anyone sent it.
      const back = await tx.update(refunds).set({ status: "canceled" }).where(waiting).returning();
      changed += back.length;
      continue;
    }
    // Worked out once, when the seat ends. Waiting for approval must not make it smaller.
    const amountCents = centsNotUsed(plan, today);
    if (amountCents === 0 || (await tx.$count(refunds, waiting)) > 0) continue;
    await tx.insert(refunds).values({ billId: plan.id, amountCents, reason: "not_renewing" });
    changed++;
  }
  return changed;
}

export type Donation = {
  hcbDonationId: string;
  /** HCB's ID for the donor, the same on every monthly charge. */
  hcbDonorId: string;
  /** The donor's name and message, where the code is. */
  text: string;
  cents: number;
  on: string;
};

/**
 * Counts one monthly donation toward the oldest unpaid renewal, or the next one if all are paid.
 * Returns null when it is not for Monet, or was counted already.
 */
export async function recordDonation(scope: Scope, donation: Donation) {
  const { tx, today } = scope;
  const { hcbDonationId, hcbDonorId, cents } = donation;
  const code = donationCode(donation.text);
  const [known] = await tx
    .select()
    .from(monthlyDonations)
    .where(eq(monthlyDonations.hcbDonorId, hcbDonorId));
  const [named] = code
    ? await tx.select().from(monthlyDonations).where(eq(monthlyDonations.code, code))
    : [];
  const found = known ?? (named?.hcbDonorId ? undefined : named);
  if (!found) return null;
  const { account } = await lockAccount(scope, found.accountId);
  if ((await tx.$count(donations, eq(donations.hcbDonationId, hcbDonationId))) > 0) return null;

  const [oldest] = await tx
    .select({ bill: bills })
    .from(bills)
    .innerJoin(cycles, eq(cycles.id, bills.cycleId))
    .where(
      and(eq(bills.accountId, account.id), eq(bills.kind, "renewal"), eq(bills.status, "open")),
    )
    .orderBy(asc(cycles.renewsOn))
    .limit(1);
  let bill = oldest?.bill;
  if (bill && bill.amountCents === cents)
    await tx
      .update(bills)
      .set({ status: "paid", payerId: found.payerId })
      .where(eq(bills.id, bill.id));
  else {
    // Another amount, such as after an upgrade or a new price. What is left stays on the open bill.
    if (bill)
      await tx
        .update(bills)
        .set(
          bill.amountCents > cents
            ? { amountCents: bill.amountCents - cents }
            : { status: "canceled" },
        )
        .where(eq(bills.id, bill.id));
    const plans = await readPlans(tx, [account.id]);
    const cycleId =
      bill?.cycleId ??
      (await currentCycle(tx, await firstPaidDay(tx, account.id, today, plans))).id;
    const prices = await readPrices(tx);
    [bill] = await tx
      .insert(bills)
      .values({
        cycleId,
        accountId: account.id,
        payerId: found.payerId,
        kind: "renewal",
        seat: cents >= prices.premium ? "premium" : "standard",
        amountCents: cents,
        status: "paid",
        billedOn: today,
      })
      .returning();
  }
  await tx.insert(donations).values({
    hcbDonationId,
    monthlyId: found.id,
    billId: bill!.id,
    amountCents: cents,
    receivedOn: donation.on,
  });
  await tx
    .update(monthlyDonations)
    .set({
      hcbDonorId,
      lastPaidOn: donation.on,
      ...(found.status === "waiting" && { status: "active" as const }),
    })
    .where(eq(monthlyDonations.id, found.id));
  await audit(scope, {
    action: "donation.count",
    target: account.id,
    after: { code: found.code, bill: bill!.code, cents },
  });
  return bill!.id;
}

/** A day inside the cycle that ends with the next unpaid renewal. */
async function firstPaidDay(tx: Tx, accountId: string, today: string, plans: Coverage[]) {
  const renewsOn = await firstUnpaidRenewal(tx, accountId, today, plans);
  return addMonths(renewsOn, -1);
}
