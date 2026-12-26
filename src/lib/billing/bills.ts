import { SEAT_CENTS, type Seat } from "~/lib/seats";
import type { Prices } from "./prices";
import { refundedCents, type Refund } from "./refunds";

export type AccountStatus =
  | "requested"
  | "awaiting_payment"
  | "queued"
  | "invited"
  | "active"
  | "suspended"
  | "removed";

export type Account = {
  id: string;
  payerId: string;
  status: AccountStatus;
  seat: Seat | null;
  /** Already paid for, but not yet confirmed in Claude. */
  goalSeat: Seat | null;
  /** A downgrade waiting for renewal. */
  renewalSeat: Seat | null;
};

export type BillKind = "renewal" | "upgrade" | "new_seat" | "plan";
/** `charging` means HCB may already be moving the money, so the bill must not change. */
export type BillStatus = "open" | "charging" | "paid" | "canceled";

export type Bill = {
  id: string;
  accountId: string;
  payerId: string;
  kind: BillKind;
  cents: number;
  status: BillStatus;
  /** The day the payer was last told this amount. */
  billedOn: string;
};

/** `unknown` is a timeout: the transfer may or may not exist, so HCB's ledger must be read first. */
export type TransferStatus = "completed" | "pending" | "failed" | "unknown";

/** Only a completed transfer pays a bill, and only a failed one may be tried again. */
export function billStatusAfter(transfer: TransferStatus): BillStatus {
  if (transfer === "completed") return "paid";
  return transfer === "failed" ? "open" : "charging";
}

const HOLDS_A_PAID_SEAT = new Set<AccountStatus>(["queued", "invited", "active"]);

/** The seat someone will have after renewal, or null if they will not have one. */
export function seatAtRenewal(account: Account): Seat | null {
  if (!HOLDS_A_PAID_SEAT.has(account.status)) return null;
  return account.renewalSeat ?? account.goalSeat ?? account.seat;
}

export type RenewalChanges = {
  create: { accountId: string; payerId: string; cents: number }[];
  /** The payer must be told again, which also restarts the two days before a charge. */
  amend: { billId: string; payerId: string; cents: number }[];
  cancel: string[];
};

/**
 * Compares one cycle's renewal bills with who has a seat now, and lists what to change.
 * It is safe to run every day: once the changes are made, it finds nothing more to do.
 * Money that is paid or on its way is never touched. Giving some back is planRefunds.
 */
export function planRenewalBills(
  accounts: Account[],
  cycleBills: Bill[],
  refunds: Refund[] = [],
  prices: Prices = SEAT_CENTS,
  /** What a plan paid ahead takes off each account's renewal. */
  credits: ReadonlyMap<string, number> = new Map(),
): RenewalChanges {
  const changes: RenewalChanges = { create: [], amend: [], cancel: [] };
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const renewals = cycleBills.filter((b) => b.kind === "renewal" && b.status !== "canceled");

  // A refund that is still waiting is canceled instead, so it does not count as gone.
  const gone = refunds.filter((r) => r.status !== "waiting");
  const sentBack = (billId: string) => refundedCents(billId, gone);

  for (const account of accounts) {
    const seat = seatAtRenewal(account);
    const mine = renewals.filter((b) => b.accountId === account.id);
    const settled = mine
      .filter((b) => b.status !== "open")
      .reduce((sum, b) => sum + b.cents - sentBack(b.id), 0);
    // After an upgrade, someone who already paid for Standard owes only the difference.
    const owed = seat ? prices[seat] - (credits.get(account.id) ?? 0) - settled : 0;
    const [open, ...extra] = mine.filter((b) => b.status === "open");
    changes.cancel.push(...extra.map((b) => b.id));
    const { id: accountId, payerId } = account;
    if (owed <= 0) {
      if (open) changes.cancel.push(open.id);
    } else if (!open) {
      changes.create.push({ accountId, payerId, cents: owed });
    } else if (open.cents !== owed || open.payerId !== payerId) {
      changes.amend.push({ billId: open.id, payerId, cents: owed });
    }
  }
  for (const bill of renewals)
    if (bill.status === "open" && !byId.has(bill.accountId)) changes.cancel.push(bill.id);
  return changes;
}

/** The seat each bill pays for. */
export type SeatBill = Bill & { seat: Seat };

/**
 * Renewals that slipped through because the seat was paid for after the last run of a cycle, or
 * while HCB was still reviewing it. `ended` and `current` are the bills of the cycle that just ended
 * and of the one that started. Only people who already had a seat before that belong in `accounts`.
 *
 * It compares seats, not money, so a later price change never bills anyone for the past.
 */
export function planMissedRenewals(
  accounts: Account[],
  ended: SeatBill[],
  current: SeatBill[],
  prices: Prices = SEAT_CENTS,
  credits: ReadonlyMap<string, number> = new Map(),
) {
  const missed: { accountId: string; payerId: string; seat: Seat; cents: number }[] = [];
  const kept = (list: SeatBill[], id: string, kind: BillKind) =>
    list.filter((b) => b.accountId === id && b.kind === kind && b.status !== "canceled");
  for (const { id, payerId, status, goalSeat, seat: now } of accounts) {
    if (!HOLDS_A_PAID_SEAT.has(status)) continue;
    // A seat that started after the renewal was paid for up to the next one.
    if (kept(current, id, "new_seat").length > 0) continue;
    const seat = kept(current, id, "upgrade").length > 0 ? "standard" : (goalSeat ?? now);
    if (!seat) continue;
    const covered = kept(ended, id, "renewal").reduce(
      (most, b) => Math.max(most, prices[b.seat]),
      credits.get(id) ?? 0,
    );
    const cents = prices[seat] - covered;
    if (cents > 0) missed.push({ accountId: id, payerId, seat, cents });
  }
  return missed;
}

/** One message for each payer, with everything they owe added up. */
export function billNotices(bills: Bill[]) {
  const notices = new Map<string, { payerId: string; cents: number; billIds: string[] }>();
  for (const bill of bills) {
    if (bill.status !== "open") continue;
    const notice = notices.get(bill.payerId) ?? { payerId: bill.payerId, cents: 0, billIds: [] };
    notice.cents += bill.cents;
    notice.billIds.push(bill.id);
    notices.set(bill.payerId, notice);
  }
  return [...notices.values()];
}

/** The final notice also goes to the member, once if they are the payer themselves. */
export function finalNotices(bills: Bill[], personOf: (accountId: string) => string) {
  return bills
    .filter((bill) => bill.status === "open")
    .map((bill) => ({
      billId: bill.id,
      personIds: [...new Set([bill.payerId, personOf(bill.accountId)])],
    }));
}

/**
 * Who loses what if nothing more is paid. A transfer HCB is still reviewing counts against nobody.
 * Someone who paid for Standard, or paid ahead for it, but not for their upgrade keeps Standard.
 */
export function unpaidAccounts(cycleBills: Bill[], prepaid: Iterable<string> = []) {
  const renewals = cycleBills.filter((b) => b.kind === "renewal");
  const covered = new Set([
    ...prepaid,
    ...renewals
      .filter((b) => b.status === "paid" || b.status === "charging")
      .map((b) => b.accountId),
  ]);
  const open = new Set(renewals.filter((b) => b.status === "open").map((b) => b.accountId));
  return {
    suspend: [...open].filter((id) => !covered.has(id)),
    keepPaidSeat: [...open].filter((id) => covered.has(id)),
  };
}
