// The daily billing job. It works out what should be true today and changes only what is not, so a
// second run on the same day does nothing, and a missed day is caught up on the next one.
import { and, asc, eq, inArray, isNull, lt, lte, sql } from "drizzle-orm";

import {
  billNotices,
  finalNotices,
  planMissedRenewals,
  planRenewalBills,
  seatAtRenewal,
  unpaidAccounts,
  type Account,
  type SeatBill,
} from "~/lib/billing/bills";
import { addMonths, scheduleFor } from "~/lib/billing/calendar";
import { planCharges, type Chargeable, type Source } from "~/lib/billing/charges";
import { isDonationExpected, planCredits, type Coverage } from "~/lib/billing/plans";
import type { Prices } from "~/lib/billing/prices";
import { planRefunds, type Refund } from "~/lib/billing/refunds";
import { dayInNewYork } from "~/lib/format";
import type { Seat } from "~/lib/seats";
import type { Db } from "~/server/db";
import {
  bills,
  claudeAccounts,
  cycles,
  donations,
  memberships,
  monthlyDonations,
  paymentBatchBills,
  paymentBatches,
  people,
  refunds,
  seatTasks,
} from "~/server/db/schema";
import { audit, currentCycle, enqueue, jobScope, readPrices, type Scope, type Tx } from "./core";
import { notify, startCharge, usableSources } from "./payments";
import { proposePlanRefunds, readPlans } from "./plans";
import { billSeat, holdsSeat, leaveSeat, moveToSeat } from "./seats";

/** Any fixed number that no other lock in this database uses. */
const DAILY_LOCK = 6_663_803;

type Cycle = typeof cycles.$inferSelect;
type BillRow = typeof bills.$inferSelect;
type Member = {
  account: typeof claudeAccounts.$inferSelect;
  membership: typeof memberships.$inferSelect;
};

const toBill = (row: BillRow) => ({ ...row, cents: row.amountCents }) satisfies SeatBill;
const toAccount = ({ account, membership }: Member): Account => ({
  ...account,
  payerId: membership.payerId,
});

export function runDailyBilling(db: Db, today: string) {
  return db.transaction(async (tx) => {
    const scope = jobScope(tx, today);
    // Two runs at once would both find the same work to do.
    await tx.execute(sql`select pg_advisory_xact_lock(${DAILY_LOCK})`);
    // Every seat stays as it is while the job works, so nobody changes one halfway through.
    await tx
      .select({ id: claudeAccounts.id })
      .from(claudeAccounts)
      .orderBy(asc(claudeAccounts.id))
      .for("update");
    const cycle = await currentCycle(tx, today);
    const prices = await readPrices(tx);

    const plans = await readPlans(tx);
    const isExpected = await donationsExpected(scope);
    const done = {
      plansDropped: await dropStalePlans(scope, cycle),
      seatsRenewed: await startDowngrades(scope),
      billedAgain: await rollOver(scope),
      billsSent: await sendRenewals(scope, cycle, prices, plans),
      suspended: await endUnpaid(scope, prices, plans),
      ...(await chargeDue(scope, isExpected)),
      finalNotices: await sendFinalNotices(scope, isExpected),
      refundsToApprove: await proposeRefunds(scope, cycle, prices, plans),
    };
    await warnAboutQueue(scope);
    if (Object.values(done).some((count) => count > 0))
      await audit(scope, { action: "billing.daily", target: cycle.id, after: { today, ...done } });
    return done;
  });
}

const currentMembers = (tx: Tx): Promise<Member[]> =>
  tx
    .select({ account: claudeAccounts, membership: memberships })
    .from(memberships)
    .innerJoin(claudeAccounts, eq(claudeAccounts.id, memberships.accountId))
    .where(isNull(memberships.endsAt))
    .orderBy(asc(claudeAccounts.id));

const billsIn = async (tx: Tx, cycleId: string) =>
  (
    await tx.select().from(bills).where(eq(bills.cycleId, cycleId)).orderBy(asc(bills.createdAt))
  ).map(toBill);

/** Downgrades that waited for this renewal. */
async function startDowngrades(scope: Scope) {
  const due = await scope.tx
    .select()
    .from(claudeAccounts)
    .where(lte(claudeAccounts.renewalSeatFrom, scope.today));
  for (const account of due)
    if (account.renewalSeat) await moveToSeat(scope, account, account.renewalSeat);
  return due.length;
}

/**
 * Plans waiting for payment. One is dropped after a month, or when its payer no longer pays for a
 * seat there. The seat goes on with a bill each month.
 */
async function dropStalePlans({ tx, today }: Scope, cycle: Cycle) {
  const open = await tx
    .select()
    .from(bills)
    .where(and(eq(bills.kind, "plan"), eq(bills.status, "open")));
  if (open.length === 0) return 0;
  const accounts = new Map((await currentMembers(tx)).map((m) => [m.account.id, toAccount(m)]));
  const isStale = (bill: BillRow) => {
    const account = accounts.get(bill.accountId);
    const wanted = account && seatAtRenewal(account) && account.payerId === bill.payerId;
    return !wanted || addMonths(bill.billedOn, 1) <= today;
  };
  const [stale, kept] = [open.filter(isStale), open.filter((bill) => !isStale(bill))];
  const ids = (list: BillRow[]) => list.map((bill) => bill.id);
  if (stale.length > 0)
    await tx
      .update(bills)
      .set({ status: "canceled" })
      .where(inArray(bills.id, ids(stale)));
  if (kept.length > 0)
    await tx
      .update(bills)
      .set({ cycleId: cycle.id })
      .where(inArray(bills.id, ids(kept)));
  return stale.length;
}

/**
 * Whether a bill can wait for the next monthly donation, so nobody is charged or warned meanwhile.
 * If this month's donation came and was too small, the rest is charged as usual.
 */
async function donationsExpected({ tx, today }: Scope) {
  const active = await tx
    .select()
    .from(monthlyDonations)
    .where(eq(monthlyDonations.status, "active"));
  const due = active.filter((row) => isDonationExpected(row.lastPaidOn, today));
  if (due.length === 0) return () => false;
  const accountIds = due.map((row) => row.accountId);
  const came = await tx
    .select({ accountId: bills.accountId, cycleId: bills.cycleId })
    .from(donations)
    .innerJoin(bills, eq(bills.id, donations.billId))
    .where(inArray(bills.accountId, accountIds));
  return (bill: BillRow) =>
    bill.kind === "renewal" &&
    accountIds.includes(bill.accountId) &&
    !came.some((row) => row.accountId === bill.accountId && row.cycleId === bill.cycleId);
}
type Expected = Awaited<ReturnType<typeof donationsExpected>>;

/** An upgrade or new seat nobody paid for by renewal is billed again, for the new cycle. */
async function rollOver(scope: Scope) {
  const { tx, today } = scope;
  const stale = await tx
    .select({ bill: bills, account: claudeAccounts, membership: memberships })
    .from(bills)
    .innerJoin(cycles, eq(cycles.id, bills.cycleId))
    .innerJoin(claudeAccounts, eq(claudeAccounts.id, bills.accountId))
    .innerJoin(
      memberships,
      and(eq(memberships.accountId, claudeAccounts.id), isNull(memberships.endsAt)),
    )
    .where(
      and(
        inArray(bills.kind, ["upgrade", "new_seat"]),
        eq(bills.status, "open"),
        // An admin may have started early. Then that seat is still owed for the old cycle.
        isNull(bills.seatTaskId),
        lte(cycles.renewsOn, today),
      ),
    );
  for (const { bill, account, membership } of stale) {
    await tx.update(bills).set({ status: "canceled" }).where(eq(bills.id, bill.id));
    const from = bill.kind === "upgrade" ? (account.goalSeat ?? account.seat) : null;
    if (from !== bill.seat) await billSeat(scope, account, membership.payerId, from, bill.seat);
  }
  return stale.length;
}

/** Creates, changes and cancels renewal bills, then tells each payer once. */
async function sendRenewals(scope: Scope, cycle: Cycle, prices: Prices, plans: Coverage[]) {
  const { tx, today } = scope;
  const members = await currentMembers(tx);
  const current = await billsIn(tx, cycle.id);
  const told: BillRow[] = [];
  const create = async (
    cycleId: string,
    bill: { accountId: string; payerId: string; seat: Seat; cents: number },
  ) => {
    const { cents: amountCents, ...rest } = bill;
    const [row] = await tx
      .insert(bills)
      .values({ ...rest, amountCents, cycleId, kind: "renewal", billedOn: today })
      .returning();
    told.push(row!);
  };

  const [ended] = await tx.select().from(cycles).where(eq(cycles.renewsOn, cycle.startsOn));
  if (ended) {
    const before = members.filter((m) => dayInNewYork(m.account.createdAt) < cycle.startsOn);
    const endedBills = await billsIn(tx, ended.id);
    for (const bill of planMissedRenewals(
      before.map(toAccount),
      endedBills,
      current,
      prices,
      planCredits(plans, ended.renewsOn, prices),
    ))
      await create(ended.id, bill);
  }

  if (today >= scheduleFor(cycle.renewsOn).created) {
    const accounts = members.map(toAccount);
    const changes = planRenewalBills(
      accounts,
      current,
      await refundsFor(tx, current),
      prices,
      planCredits(plans, cycle.renewsOn, prices),
    );
    const seatOf = new Map(accounts.map((account) => [account.id, seatAtRenewal(account)]));
    if (changes.cancel.length > 0)
      await tx.update(bills).set({ status: "canceled" }).where(inArray(bills.id, changes.cancel));
    for (const bill of changes.create)
      await create(cycle.id, { ...bill, seat: seatOf.get(bill.accountId)! });
    for (const { billId, payerId, cents } of changes.amend) {
      const { accountId } = current.find((bill) => bill.id === billId)!;
      told.push(
        await sendAgain(scope, billId, {
          payerId,
          amountCents: cents,
          seat: seatOf.get(accountId)!,
        }),
      );
    }
  }
  await tellPayers(scope, told);
  return told.length;
}

/** The payer hears about it today, so every step after that starts over. */
async function sendAgain({ tx, today }: Scope, billId: string, change: Partial<BillRow> = {}) {
  const [row] = await tx
    .update(bills)
    .set({ ...change, billedOn: today, hold: null, finalNoticeOn: null })
    .where(eq(bills.id, billId))
    .returning();
  return row!;
}

async function tellPayers({ tx, today }: Scope, told: BillRow[]) {
  for (const { payerId, billIds, cents } of billNotices(told.map(toBill)))
    await notify(tx, {
      key: `renewal:${billIds[0]}:${today}:${cents}`,
      to: payerId,
      notice: "renewal",
      about: told.filter((bill) => billIds.includes(bill.id)),
    });
}

/** Seats nobody paid for by the end of the grace period. */
async function endUnpaid(scope: Scope, prices: Prices, plans: Coverage[]) {
  const { tx, today } = scope;
  let ended = 0;
  const again: BillRow[] = [];
  for (const cycle of await cyclesWithOpenBills(tx)) {
    const all = await billsIn(tx, cycle.id);
    const isDue = (bill: SeatBill) =>
      bill.kind === "renewal" &&
      bill.status === "open" &&
      today >= scheduleFor(cycle.renewsOn, bill.billedOn).renewal;
    const due = all.filter(isDue);
    // The job missed days, or HCB held the money until now. Nobody loses a seat without a warning.
    const unwarned = due.filter((bill) => !bill.finalNoticeOn || bill.finalNoticeOn >= today);
    for (const bill of unwarned) again.push(await sendAgain(scope, bill.id));

    const waiting = new Set(unwarned.map((bill) => bill.id));
    const counted = all.filter(
      (bill) => !waiting.has(bill.id) && (bill.status !== "open" || isDue(bill)),
    );
    const { suspend, keepPaidSeat } = unpaidAccounts(
      counted,
      planCredits(plans, cycle.renewsOn, prices).keys(),
    );
    const members = new Map((await currentMembers(tx)).map((m) => [m.account.id, m]));
    for (const id of [...suspend, ...keepPaidSeat]) {
      const member = members.get(id);
      const unpaid = due.filter((bill) => bill.accountId === id);
      if (!member || !holdsSeat(member.account)) continue;
      if (suspend.includes(id)) {
        await leaveSeat(scope, member, "suspend");
        for (const to of new Set([unpaid[0]!.payerId, member.account.personId]))
          await notify(tx, {
            key: `suspended:${unpaid[0]!.id}:${to}`,
            to,
            notice: "suspended",
            about: unpaid,
          });
      } else {
        // They paid for Standard but not for their upgrade.
        const billIds = unpaid.map((bill) => bill.id);
        await tx.update(bills).set({ status: "canceled" }).where(inArray(bills.id, billIds));
        await moveToSeat(scope, member.account, "standard");
      }
      ended++;
    }
  }
  await tellPayers(scope, again);
  return ended;
}

const cyclesWithOpenBills = async (tx: Tx) =>
  (
    await tx
      .selectDistinct({ cycle: cycles })
      .from(cycles)
      .innerJoin(bills, eq(bills.cycleId, cycles.id))
      .where(eq(bills.status, "open"))
      .orderBy(asc(cycles.renewsOn))
  ).map((row) => row.cycle);

/** Starts the transfers due today, and tells payers about bills that cannot be charged. */
async function chargeDue(scope: Scope, isExpected: Expected) {
  const { tx, today } = scope;
  const members = new Map((await currentMembers(tx)).map((m) => [m.account.id, m]));
  const sources = await usableSources(tx);
  let charges = 0;
  let held = 0;
  for (const cycle of await cyclesWithOpenBills(tx)) {
    const open = (await billsIn(tx, cycle.id)).filter((bill) => bill.status === "open");
    const batches = await tx
      .select()
      .from(paymentBatches)
      .where(eq(paymentBatches.cycleId, cycle.id));
    const tries = await tx
      .select({ billId: paymentBatchBills.billId, batch: paymentBatches })
      .from(paymentBatchBills)
      .innerJoin(paymentBatches, eq(paymentBatches.id, paymentBatchBills.batchId))
      .where(
        inArray(
          paymentBatchBills.billId,
          open.map((bill) => bill.id),
        ),
      )
      .orderBy(asc(paymentBatches.createdAt));
    const asSource = (row?: (typeof sources)[number]): Source | null =>
      row
        ? {
            id: row.id,
            autopay: row.autopay,
            capCents: row.monthlyCapCents,
            chargedCents: batches
              .filter((batch) => batch.sourceId === row.id && batch.status !== "failed")
              .reduce((sum, batch) => sum + batch.amountCents, 0),
          }
        : null;
    const items = open.flatMap((bill): Chargeable[] => {
      if (isExpected(bill)) return [];
      // Tries from before the bill changed do not count: it may even have a new payer.
      const mine = tries.filter((t) => t.billId === bill.id && t.batch.chargedOn >= bill.billedOn);
      if (mine.some((t) => t.batch.chargedOn === today)) return [];
      const theirs = sources.filter((source) => source.personId === bill.payerId);
      const override = members.get(bill.accountId)?.membership.fundingOverrideId;
      return [
        {
          bill,
          attempts: mine.map(({ batch }) => ({ role: batch.role, status: batch.status })),
          funding: {
            member: asSource(theirs.find((source) => source.id === override)),
            primary: asSource(theirs.find((source) => source.rank === 1)),
            backup: asSource(theirs.find((source) => source.rank === 2)),
          },
        },
      ];
    });
    const plan = planCharges(items, today, cycle.renewsOn);
    for (const batch of plan.batches) await startCharge(scope, cycle.id, batch);
    charges += plan.batches.length;

    const byId = new Map(open.map((bill) => [bill.id, bill]));
    const news = plan.holds.flatMap(({ billIds, reason }) =>
      billIds
        .map((id) => ({ bill: byId.get(id)!, reason }))
        .filter(({ bill }) => bill.hold !== reason),
    );
    for (const { bill, reason } of news)
      await tx.update(bills).set({ hold: reason }).where(eq(bills.id, bill.id));
    for (const group of Map.groupBy(
      news,
      ({ bill, reason }) => `${bill.payerId}:${reason}`,
    ).values()) {
      const { bill, reason } = group[0]!;
      const about = group.map((item) => item.bill);
      await notify(tx, {
        key: `held:${reason}:${bill.id}:${today}`,
        to: bill.payerId,
        notice: "charge_held",
        about,
      });
    }
    held += news.length;
  }
  return { charges, held };
}

/** Once a day while a seat change has waited for more than a day. */
async function warnAboutQueue({ tx, today }: Scope) {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const count = await tx.$count(
    seatTasks,
    and(eq(seatTasks.status, "open"), lt(seatTasks.createdAt, yesterday)),
  );
  if (count === 0) return;
  const admins = await tx
    .select({ id: people.id })
    .from(people)
    .where(inArray(people.role, ["operator", "owner"]));
  for (const { id } of admins)
    await enqueue(tx, {
      channel: "slack",
      key: `queue:${id}:${today}`,
      payload: { to: id, notice: "queue_waiting", count },
    });
}

/** The last warning goes to the payer and the person whose seat it is, one message each. */
async function sendFinalNotices(scope: Scope, isExpected: Expected) {
  const { tx, today } = scope;
  const rows = await tx
    .select({ bill: bills, renewsOn: cycles.renewsOn, personId: claudeAccounts.personId })
    .from(bills)
    .innerJoin(cycles, eq(cycles.id, bills.cycleId))
    .innerJoin(claudeAccounts, eq(claudeAccounts.id, bills.accountId))
    .where(and(eq(bills.kind, "renewal"), eq(bills.status, "open"), isNull(bills.finalNoticeOn)))
    .orderBy(asc(bills.createdAt));
  const due = rows.filter(
    ({ bill, renewsOn }) =>
      !isExpected(bill) && today >= scheduleFor(renewsOn, bill.billedOn).notice,
  );
  if (due.length === 0) return 0;
  const personOf = new Map(due.map(({ bill, personId }) => [bill.accountId, personId]));
  const byPerson = new Map<string, BillRow[]>();
  for (const { billId, personIds } of finalNotices(
    due.map(({ bill }) => toBill(bill)),
    (accountId) => personOf.get(accountId)!,
  ))
    for (const personId of personIds)
      byPerson.set(personId, [
        ...(byPerson.get(personId) ?? []),
        due.find(({ bill }) => bill.id === billId)!.bill,
      ]);
  for (const [personId, about] of byPerson)
    await notify(tx, {
      key: `final:${about[0]!.id}:${personId}:${today}`,
      to: personId,
      notice: "final_notice",
      about,
    });
  await tx
    .update(bills)
    .set({ finalNoticeOn: today })
    .where(
      inArray(
        bills.id,
        due.map(({ bill }) => bill.id),
      ),
    );
  return due.length;
}

async function refundsFor(tx: Tx, about: { id: string }[]): Promise<Refund[]> {
  const billIds = about.map((bill) => bill.id);
  const rows = await tx.select().from(refunds).where(inArray(refunds.billId, billIds));
  return rows.map((row) => ({ ...row, cents: row.amountCents }));
}

/** Lists money to give back. Nothing goes out until an operator approves it. */
async function proposeRefunds(scope: Scope, current: Cycle, prices: Prices, plans: Coverage[]) {
  const { tx, today } = scope;
  const accounts = (await currentMembers(tx)).map(toAccount);
  // Paid for, but nobody was asked to change Claude, or they were told not to after all.
  const never = await tx
    .select({ id: bills.id, cycleId: bills.cycleId })
    .from(bills)
    .leftJoin(seatTasks, eq(seatTasks.id, bills.seatTaskId))
    .where(
      and(
        inArray(bills.kind, ["upgrade", "new_seat"]),
        eq(bills.status, "paid"),
        sql`(${bills.seatTaskId} is null or ${seatTasks.status} = 'canceled')`,
      ),
    );
  const undelivered = new Set(never.map((bill) => bill.id));
  const cycleIds = [...new Set([current.id, ...never.map((bill) => bill.cycleId)])];
  const holders = accounts.filter((account) => seatAtRenewal(account) !== null);
  let changed = await proposePlanRefunds(scope, new Set(holders.map((account) => account.id)));
  for (const cycle of await tx.select().from(cycles).where(inArray(cycles.id, cycleIds))) {
    const cycleBills = await billsIn(tx, cycle.id);
    const { create, cancel } = planRefunds({
      accounts,
      cycleBills,
      refunds: await refundsFor(tx, cycleBills),
      undelivered,
      today,
      renewsOn: cycle.renewsOn,
      prices,
      credits: planCredits(plans, cycle.renewsOn, prices),
    });
    if (cancel.length > 0)
      await tx.update(refunds).set({ status: "canceled" }).where(inArray(refunds.id, cancel));
    if (create.length > 0)
      await tx
        .insert(refunds)
        .values(create.map(({ cents, ...refund }) => ({ ...refund, amountCents: cents })));
    changed += create.length + cancel.length;
  }
  return changed;
}
