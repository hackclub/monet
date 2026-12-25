import { eq } from "drizzle-orm";

import type { Prices } from "~/lib/billing/prices";
import { authorize } from "~/server/api/trpc";
import { bills, fundingSources, refunds, settings } from "~/server/db/schema";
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

export type SourceSettings = {
  sourceId: string;
  /** 1 is charged first, 2 is the backup, and null is only used where a member is set to it. */
  rank: 1 | 2 | null;
  autopay: boolean;
  monthlyCapCents: number | null;
};

export function updateSource(ctx: ActionContext, { sourceId, ...next }: SourceSettings) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    // Locking all of them keeps two changes from both taking the same rank.
    const mine = await tx
      .select()
      .from(fundingSources)
      .where(eq(fundingSources.personId, viewer.personId))
      .orderBy(fundingSources.id)
      .for("update");
    const before = mine.find((source) => source.id === sourceId);
    if (!before) return refuse("notTheirSource", "NOT_FOUND");
    if (next.rank) {
      const holder = mine.find((source) => source.rank === next.rank && source.id !== sourceId);
      // The two swap places, by way of having no rank, because a rank can only be held once.
      await tx.update(fundingSources).set({ rank: null }).where(eq(fundingSources.id, sourceId));
      if (holder)
        await tx
          .update(fundingSources)
          .set({ rank: before.rank })
          .where(eq(fundingSources.id, holder.id));
    }
    await tx.update(fundingSources).set(next).where(eq(fundingSources.id, sourceId));
    const { rank, autopay, monthlyCapCents } = before;
    await audit(scope, {
      action: "source.change",
      target: sourceId,
      before: { rank, autopay, monthlyCapCents },
      after: next,
    });
    return next;
  });
}
