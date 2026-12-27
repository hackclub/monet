import { and, eq, isNull } from "drizzle-orm";

import { donationCode } from "~/lib/billing/plans";
import { authorize } from "~/server/api/trpc";
import { bills, donations } from "~/server/db/schema";
import type { HcbDonation } from "~/server/hcb/client";
import { audit, inTransaction, lockAccount, refuse, type ActionContext, type Scope } from "./core";
import { recordDonation } from "./plans";
import { settleBill } from "./seats";

/**
 * Finds out what a donation pays for. One with a Monet code that fits nothing is kept for an admin
 * to look at. Returns false for donations that have nothing to do with Monet.
 */
export async function countDonation(scope: Scope, donation: HcbDonation) {
  const { tx } = scope;
  const { id: hcbDonationId, donorId: hcbDonorId, text, cents, on } = donation;
  if (hcbDonorId && (await recordDonation(scope, { hcbDonationId, hcbDonorId, text, cents, on })))
    return true;
  const code = donationCode(text);
  if (!code) return false;
  const row = { hcbDonationId, code, amountCents: cents, receivedOn: on };
  const byCode = eq(bills.code, code);
  const [found] = await tx.select().from(bills).where(byCode);
  if (found) {
    const { account } = await lockAccount(scope, found.accountId);
    const [bill] = await tx.select().from(bills).where(byCode).for("update");
    // More is fine: HCB lets a donor cover its fee on top.
    if (bill?.status === "open" && cents >= bill.amountCents) {
      await settleBill(scope, bill);
      await tx.insert(donations).values({ ...row, billId: bill.id });
      await audit(scope, {
        action: "donation.count",
        target: account.id,
        after: { bill: bill.code, cents },
      });
      return true;
    }
  }
  await tx.insert(donations).values(row);
  return true;
}

/** An admin has sorted out a donation that fits no bill. */
export function closeDonation(ctx: ActionContext, input: { hcbDonationId: string }) {
  return inTransaction(ctx, async (scope) => {
    authorize(ctx.viewer, "workQueue");
    const [row] = await scope.tx
      .update(donations)
      .set({ closedById: ctx.viewer.personId })
      .where(
        and(
          eq(donations.hcbDonationId, input.hcbDonationId),
          isNull(donations.billId),
          isNull(donations.closedById),
        ),
      )
      .returning();
    if (!row) return refuse("alreadyAnswered");
    await audit(scope, {
      action: "donation.close",
      target: row.hcbDonationId,
      after: { code: row.code, cents: row.amountCents },
    });
    return { code: row.code };
  });
}
