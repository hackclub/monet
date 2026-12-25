import { z } from "zod";

import { pricesSchema } from "~/server/actions/core";
import { approveRefund, setPrices } from "~/server/actions/money";
import { openTaskEarly } from "~/server/actions/seats";
import { createTRPCRouter, procedureFor } from "~/server/api/trpc";

export const adminRouter = createTRPCRouter({
  approveRefund: procedureFor("approveRefund")
    .input(z.object({ refundId: z.uuid() }))
    .mutation(({ ctx, input }) => approveRefund(ctx, input)),
  openTaskEarly: procedureFor("workQueue")
    .input(z.object({ billId: z.uuid() }))
    .mutation(({ ctx, input }) => openTaskEarly(ctx, input)),
  setPrices: procedureFor("changePolicy")
    .input(pricesSchema)
    .mutation(({ ctx, input }) => setPrices(ctx, input)),
});
