import { SEAT_CENTS } from "~/lib/seats";
import { seatAtRenewal, type Account, type Bill } from "./bills";
import type { Prices } from "./prices";

/**
 * `waiting` needs an operator to approve it, because it sends money out. `sending` means HCB may
 * already be moving the money. Only a `waiting` refund can still be canceled.
 */
export type RefundStatus = "waiting" | "sending" | "sent" | "canceled";
export type RefundReason = "not_renewing" | "smaller_seat" | "never_delivered";
export type Refund = {
  id: string;
  billId: string;
  cents: number;
  reason: RefundReason;
  status: RefundStatus;
};
export type NewRefund = Pick<Refund, "billId" | "cents" | "reason">;

/** What has gone back, or is on its way back, for a bill. */
export const refundedCents = (billId: string, refunds: Refund[]) =>
  refunds
    .filter((r) => r.billId === billId && r.status !== "canceled")
    .reduce((sum, r) => sum + r.cents, 0);

type Input = {
  accounts: Account[];
  cycleBills: Bill[];
  refunds: Refund[];
  /** Paid upgrades and new seats that were called off before anyone changed Claude. */
  undelivered: ReadonlySet<string>;
  today: string;
  renewsOn: string;
  prices?: Prices;
  /** What a plan paid ahead takes off each account's renewal. */
  credits?: ReadonlyMap<string, number>;
};

/**
 * Works out what to give back. Claude refunds nothing once a cycle has started, so Monet returns
 * only money it has not spent yet:
 *
 * - a renewal, until the day before it starts, if the person leaves or moves to a smaller seat
 * - an upgrade or new seat that never happened, at any time
 *
 * It is safe to run every day. A refund never exceeds what was paid, and a waiting refund is
 * canceled if the person changes their mind.
 */
export function planRefunds(input: Input): { create: NewRefund[]; cancel: string[] } {
  const { accounts, cycleBills, refunds, undelivered, today, renewsOn } = input;
  const prices = input.prices ?? SEAT_CENTS;
  const create: NewRefund[] = [];
  const cancel: string[] = [];
  const seats = new Map(accounts.map((account) => [account.id, seatAtRenewal(account)]));

  /** Makes the refunds for some bills add up to `target`, newest bill first. */
  const settle = (bills: Bill[], target: number, reason: RefundReason) => {
    let left = target - bills.reduce((sum, b) => sum + refundedCents(b.id, refunds), 0);
    if (left < 0) {
      // Too much is going back. Withdraw what has not been sent, then work it out again.
      const waiting = refunds.filter(
        (r) => r.status === "waiting" && bills.some((b) => b.id === r.billId),
      );
      cancel.push(...waiting.map((r) => r.id));
      left += waiting.reduce((sum, r) => sum + r.cents, 0);
    }
    const kept = refunds.filter((r) => !cancel.includes(r.id));
    for (const bill of bills.toReversed()) {
      const cents = Math.min(left, bill.cents - refundedCents(bill.id, kept));
      if (cents <= 0) continue;
      create.push({ billId: bill.id, cents, reason });
      left -= cents;
    }
  };

  const paid = cycleBills.filter((bill) => bill.status === "paid");
  for (const bill of paid)
    if (bill.kind === "upgrade" || bill.kind === "new_seat")
      settle([bill], undelivered.has(bill.id) ? bill.cents : 0, "never_delivered");

  // From renewal day, Claude has been paid for these seats.
  if (today >= renewsOn) return { create, cancel };
  const renewals = Map.groupBy(
    paid.filter((bill) => bill.kind === "renewal"),
    (bill) => bill.accountId,
  );
  for (const [accountId, bills] of renewals) {
    const seat = seats.get(accountId) ?? null;
    const total = bills.reduce((sum, bill) => sum + bill.cents, 0);
    const needed = seat ? Math.max(0, prices[seat] - (input.credits?.get(accountId) ?? 0)) : 0;
    const extra = Math.max(0, total - needed);
    settle(bills, extra, seat ? "smaller_seat" : "not_renewing");
  }
  return { create, cancel };
}
