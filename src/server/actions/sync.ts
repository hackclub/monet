// Carries out what Monet decided: sends transfers, asks HCB how they are going, and counts
// donations. HCB cannot tell a repeated transfer from a new one, so the order here matters:
//
// 1. Write down that a transfer is about to be sent, and save that.
// 2. Send it.
// 3. Write down the answer. With no answer, look for it in HCB's ledger before trying again.
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { TransferStatus } from "~/lib/billing/bills";
import { addDays } from "~/lib/billing/calendar";
import type { Db } from "~/server/db";
import {
  bills,
  donations,
  fundingSources,
  hcbConnections,
  paymentAttempts,
  paymentBatchBills,
  paymentBatches,
  people,
  refunds,
} from "~/server/db/schema";
import { HcbRefusedError, HcbSignedOutError, type Hcb, type Transfer } from "~/server/hcb/client";
import { accessToken, markSignedOut } from "~/server/hcb/connections";
import { jobScope } from "./core";
import { recordRefund, recordTransfer } from "./payments";
import { countDonation } from "./donations";

/** Any fixed number that no other lock in this database uses. */
const SYNC_LOCK = 6_663_805;
/** How long a transfer with no answer may still turn up in HCB. */
const STILL_ARRIVING = 15 * 60 * 1000;
/** A donation can reach HCB's ledger late, and each one counts only once. */
const DONATION_DAYS = 45;

type Move = {
  kind: "charge" | "refund";
  id: string;
  /** Whose HCB login sends it. */
  personId: string;
  fromId: string;
  toId: string;
  cents: number;
  name: string;
  sentAt: Date | null;
  transactionId: string | null;
};
type Result = {
  status: TransferStatus;
  transfer?: Transfer;
  /** HCB was asked to send it just now, whatever came of that. */
  asked?: true;
};

/** Safe to run as often as wanted, and at the same time as anything else. */
export function syncHcb({
  db,
  hcb,
  today,
  wait = false,
}: {
  db: Db;
  hcb: Hcb;
  today: string;
  /** Wait for another run to finish, instead of leaving the work to it. */
  wait?: boolean;
}) {
  return db.transaction(async (lock) => {
    const done = { sent: 0, settled: 0, donations: null as number | null, failed: 0 };
    if (wait) await lock.execute(sql`select pg_advisory_xact_lock(${SYNC_LOCK})`);
    else {
      const [row] = await lock.execute<{ free: boolean }>(
        sql`select pg_try_advisory_xact_lock(${SYNC_LOCK}) as free`,
      );
      if (!row?.free) return { ...done, busy: true };
    }
    for (const move of [...(await charges(db, hcb)), ...(await refundMoves(db, hcb))]) {
      try {
        const result = await advance(db, hcb, move, today);
        if (!result) continue;
        if (!move.sentAt && result.asked) done.sent++;
        await finish(db, move, result, today);
        if (result.status === "completed" || result.status === "failed") done.settled++;
      } catch (error) {
        if (error instanceof HcbSignedOutError) await markSignedOut(db, move.personId, today);
        // One transfer that cannot be looked up must not hold up the rest.
        logFailure(`${move.kind} ${move.id}`, error);
        done.failed++;
      }
    }
    done.donations = await readDonations(db, hcb, today);
    return { ...done, busy: false };
  });
}

const logFailure = (what: string, error: unknown) =>
  console.error(`HCB: could not finish ${what}: ${error instanceof Error ? error.name : "error"}`);

/** Takes one transfer a step further. Null means there is nothing new to say. */
async function advance(db: Db, hcb: Hcb, move: Move, today: string): Promise<Result | null> {
  const token = await accessToken(db, hcb, move.personId, today);
  if (move.sentAt) {
    // It may have happened, so without a login there is only waiting.
    if (!token) return null;
    if (move.transactionId) {
      const transfer = await hcb.readTransfer(token, move.fromId, move.transactionId);
      return transfer.status === "pending" ? null : { status: transfer.status, transfer };
    }
    const found = (await hcb.findTransfers(token, move.fromId, move.name)).filter(
      (t) => t.name === move.name && t.toId === move.toId && t.cents === move.cents,
    );
    if (found[0]) return { status: found[0].status, transfer: found[0] };
    if (Date.now() - move.sentAt.getTime() < STILL_ARRIVING) return null;
  }
  if (!token) return { status: "failed" };
  await markSending(db, move);
  try {
    const { fromId, toId, cents, name } = move;
    const transfer = await hcb.createTransfer(token, { fromId, toId, cents, name });
    return { status: transfer.status, transfer, asked: true };
  } catch (error) {
    if (error instanceof HcbSignedOutError) await markSignedOut(db, move.personId, today);
    if (error instanceof HcbRefusedError) return { status: "failed", asked: true };
    logFailure(`${move.kind} ${move.id}`, error);
    return { status: "unknown", asked: true };
  }
}

function markSending(db: Db, { kind, id }: Move) {
  const sentAt = new Date();
  return kind === "charge"
    ? db.update(paymentAttempts).set({ sentAt }).where(eq(paymentAttempts.batchId, id))
    : db.update(refunds).set({ sentAt }).where(eq(refunds.id, id));
}

const finish = (db: Db, move: Move, { status, transfer }: Result, today: string) =>
  db.transaction(async (tx) => {
    const scope = jobScope(tx, today);
    const ids = transfer && {
      hcbTransferId: transfer.id,
      hcbTransactionId: transfer.transactionId,
    };
    if (move.kind === "charge") await recordTransfer(scope, { batchId: move.id, status, ...ids });
    else await recordRefund(scope, { refundId: move.id, status, ...ids });
  });

async function charges(db: Db, hcb: Hcb): Promise<Move[]> {
  const rows = await db
    .select({ batch: paymentBatches, attempt: paymentAttempts, source: fundingSources })
    .from(paymentBatches)
    .innerJoin(paymentAttempts, eq(paymentAttempts.batchId, paymentBatches.id))
    .innerJoin(fundingSources, eq(fundingSources.id, paymentBatches.sourceId))
    .where(inArray(paymentBatches.status, ["pending", "unknown"]))
    .orderBy(asc(paymentBatches.createdAt));
  return rows.map(({ batch, attempt, source }) => ({
    kind: "charge",
    id: batch.id,
    personId: source.personId,
    fromId: source.hcbOrgId,
    toId: hcb.clearinghouseId,
    cents: batch.amountCents,
    name: `Claude seats ${batch.code}`,
    sentAt: attempt.sentAt,
    transactionId: attempt.hcbTransactionId,
  }));
}

/** Refunds go back to the organization that paid, sent by whoever approved them. */
async function refundMoves(db: Db, hcb: Hcb): Promise<Move[]> {
  const paidBy = alias(paymentBatches, "paid_by");
  const rows = await db
    .select({ refund: refunds, code: bills.code, orgId: fundingSources.hcbOrgId })
    .from(refunds)
    .innerJoin(bills, eq(bills.id, refunds.billId))
    .innerJoin(paymentBatchBills, eq(paymentBatchBills.billId, bills.id))
    .innerJoin(
      paidBy,
      and(eq(paidBy.id, paymentBatchBills.batchId), eq(paidBy.status, "completed")),
    )
    .innerJoin(fundingSources, eq(fundingSources.id, paidBy.sourceId))
    .where(and(eq(refunds.status, "sending"), isNotNull(refunds.approvedById)))
    .orderBy(asc(refunds.createdAt));
  return rows.map(({ refund, code, orgId }) => ({
    kind: "refund",
    id: refund.id,
    personId: refund.approvedById!,
    fromId: hcb.clearinghouseId,
    toId: orgId,
    cents: refund.amountCents,
    // One bill can have several refunds, so its code alone would not tell them apart.
    name: `Claude refund ${code} ${refund.id.slice(0, 8)}`,
    sentAt: refund.sentAt,
    transactionId: refund.hcbTransactionId,
  }));
}

/** Reads donations with the login of any admin on the clearinghouse's team. Null if nobody can. */
async function readDonations(db: Db, hcb: Hcb, today: string) {
  const readers = await db
    .select({ personId: hcbConnections.personId })
    .from(hcbConnections)
    .innerJoin(people, eq(people.id, hcbConnections.personId))
    .where(
      and(
        inArray(people.role, ["operator", "owner"]),
        eq(hcbConnections.onClearinghouse, true),
        isNull(hcbConnections.brokenAt),
      ),
    )
    .orderBy(asc(hcbConnections.createdAt));
  for (const { personId } of readers) {
    const token = await accessToken(db, hcb, personId, today);
    if (!token) continue;
    let found;
    try {
      found = await hcb.donations(token, hcb.clearinghouseId, addDays(today, -DONATION_DAYS));
    } catch (error) {
      // They may have left the clearinghouse's team. Anything else stops the job, because
      // charging without knowing who donated could take money twice.
      if (error instanceof HcbRefusedError) continue;
      throw error;
    }
    const known = new Set(
      (await db.select({ id: donations.hcbDonationId }).from(donations)).map((row) => row.id),
    );
    let counted = 0;
    for (const donation of found.toSorted((a, b) => a.on.localeCompare(b.on))) {
      if (donation.refunded || known.has(donation.id)) continue;
      if (await db.transaction((tx) => countDonation(jobScope(tx, today), donation))) counted++;
    }
    return counted;
  }
  return null;
}
