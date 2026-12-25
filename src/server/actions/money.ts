import { eq } from "drizzle-orm";

import type { Prices } from "~/lib/billing/prices";
import { authorize } from "~/server/api/trpc";
import { bills, refunds, settings } from "~/server/db/schema";
import {
  audit,
  enqueue,
  inTransaction,
  PRICES,
  readPrices,
  refuse,
  type ActionContext,
} from "./core";

export function approveRefund(ctx: ActionContext, input: { refundId: string }) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    authorize(viewer, "approveRefund");
    const [refund] = await tx
      .select()
      .from(refunds)
      .where(eq(refunds.id, input.refundId))
      .for("update");
    if (!refund) return refuse("noSuchRefund", "NOT_FOUND");
    if (refund.status !== "waiting") refuse("alreadyAnswered");
    const [bill] = await tx.select().from(bills).where(eq(bills.id, refund.billId));
    // Nobody approves money coming back to themselves.
    if (bill!.payerId === viewer.personId) refuse("ownRefund");
    await tx
      .update(refunds)
      .set({ status: "sending", approvedById: viewer.personId })
      .where(eq(refunds.id, refund.id));
    await enqueue(tx, {
      channel: "hcb",
      key: `refund:${refund.id}`,
      payload: { refundId: refund.id, code: bill!.code, cents: refund.amountCents },
    });
    await audit(scope, {
      action: "refund.approve",
      target: refund.id,
      before: { status: "waiting" },
      after: { status: "sending", code: bill!.code, cents: refund.amountCents },
    });
    return { code: bill!.code, cents: refund.amountCents };
  });
}

/** Changes what future bills cost. Bills already sent keep their price until the daily job runs. */
export function setPrices(ctx: ActionContext, prices: Prices) {
  return inTransaction(ctx, async (scope) => {
    authorize(ctx.viewer, "changePolicy");
    const before = await readPrices(scope.tx);
    const row = { value: prices, updatedById: ctx.viewer.personId, updatedAt: new Date() };
    await scope.tx
      .insert(settings)
      .values({ key: PRICES, ...row })
      .onConflictDoUpdate({ target: settings.key, set: row });
    await audit(scope, { action: "prices.change", target: PRICES, before, after: prices });
    return prices;
  });
}
