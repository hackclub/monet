import { and, eq, inArray } from "drizzle-orm";

import { billStatusAfter, type TransferStatus } from "~/lib/billing/bills";
import type { Batch } from "~/lib/billing/charges";
import { bills, paymentAttempts, paymentBatchBills, paymentBatches } from "~/server/db/schema";
import { enqueue, lockAccount, type Scope, type Tx } from "./core";
import { settleBill } from "./seats";

type Bill = typeof bills.$inferSelect;

type Notice = {
  key: string;
  to: string;
  notice: string;
  about: Pick<Bill, "code" | "amountCents">[];
};
/** One message with a total, however many bills it is about. */
export function notify(tx: Tx, { key, to, notice, about }: Notice) {
  const code = about.map((bill) => bill.code).join(", ");
  const cents = about.reduce((sum, bill) => sum + bill.amountCents, 0);
  return enqueue(tx, { channel: "slack", key, payload: { to, notice, code, cents } });
}

/** Writes down one transfer. The bills cannot change again until HCB says how it went. */
export async function startCharge({ tx, today }: Scope, cycleId: string, charge: Batch) {
  const { sourceId, kind, role, cents, billIds } = charge;
  const [batch] = await tx
    .insert(paymentBatches)
    .values({
      cycleId,
      sourceId,
      kind,
      role,
      amountCents: cents,
      status: "pending",
      chargedOn: today,
    })
    .returning();
  const { id: batchId, code } = batch!;
  await tx.insert(paymentBatchBills).values(billIds.map((billId) => ({ batchId, billId })));
  await tx.insert(paymentAttempts).values({ batchId, status: "pending" });
  await tx.update(bills).set({ status: "charging", hold: null }).where(inArray(bills.id, billIds));
  await enqueue(tx, {
    channel: "hcb",
    key: `batch:${batchId}`,
    payload: { batchId, sourceId, code, cents },
  });
  return batch!;
}

/** What HCB says about a transfer. Hearing the same thing twice, or late, changes nothing. */
export async function recordTransfer(
  scope: Scope,
  input: { batchId: string; status: TransferStatus; hcbTransferId?: string },
) {
  const { tx, today } = scope;
  const { batchId, status, hcbTransferId } = input;
  const inBatch = await tx
    .select({ id: bills.id, accountId: bills.accountId })
    .from(paymentBatchBills)
    .innerJoin(bills, eq(bills.id, paymentBatchBills.billId))
    .where(eq(paymentBatchBills.batchId, batchId))
    .orderBy(bills.accountId);
  // Seats are locked before their bills everywhere, so two changes cannot block each other.
  for (const { accountId } of inBatch) await lockAccount(scope, accountId);
  const [batch] = await tx
    .select()
    .from(paymentBatches)
    .where(eq(paymentBatches.id, batchId))
    .for("update");
  if (!batch) throw new Error("There is no such transfer");
  if (batch.status === "completed" || batch.status === "failed") return batch.status;

  const settled = status === "completed" || status === "failed";
  await tx.update(paymentBatches).set({ status }).where(eq(paymentBatches.id, batchId));
  await tx
    .update(paymentAttempts)
    .set({
      status,
      ...(hcbTransferId && { hcbTransferId }),
      finishedAt: settled ? new Date() : null,
    })
    .where(eq(paymentAttempts.batchId, batchId));
  if (!settled) return status;

  await tx
    .update(paymentBatchBills)
    .set({ settled: true })
    .where(eq(paymentBatchBills.batchId, batchId));
  const billIds = inBatch.map((bill) => bill.id);
  const charged = await tx
    .update(bills)
    .set({ status: billStatusAfter(status) })
    .where(and(inArray(bills.id, billIds), eq(bills.status, "charging")))
    .returning();
  if (status === "completed") for (const bill of charged) await settleBill(scope, bill);
  else if (charged[0])
    await notify(tx, {
      key: `failed:${batchId}:${today}`,
      to: charged[0].payerId,
      notice: "charge_failed",
      about: charged,
    });
  return status;
}
