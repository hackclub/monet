import { z } from "zod";

import { pricesSchema } from "~/server/actions/core";
import { closeDonation } from "~/server/actions/donations";
import { approveRefund, setInvoice, setPrices } from "~/server/actions/money";
import { checkList, completeTask, importList, queueFix } from "~/server/actions/queue";
import { adoptMembers, openTaskEarly } from "~/server/actions/seats";
import { createTRPCRouter, procedureFor } from "~/server/api/trpc";

/** Far more than 150 seats need, and small enough to read at once. */
const memberList = z.object({ csv: z.string().max(1_000_000), savedAt: z.date() });

export const adminRouter = createTRPCRouter({
  adoptMembers: procedureFor("workQueue")
    .input(
      z.object({
        emails: z.array(z.string().max(254)).min(1).max(500),
        teamId: z.uuid(),
        payer: z.enum(["sponsor", "member"]),
      }),
    )
    .mutation(({ ctx, input }) => adoptMembers(ctx, input)),
  /** A mutation only because the file is too big for a web address. It changes nothing. */
  checkList: procedureFor("importCsv")
    .input(memberList)
    .mutation(({ ctx, input }) => checkList(ctx, input)),
  completeTask: procedureFor("workQueue")
    .input(z.object({ taskId: z.uuid(), toSeat: z.enum(["standard", "premium"]).nullable() }))
    .mutation(({ ctx, input }) => completeTask(ctx, input)),
  importList: procedureFor("importCsv")
    .input(memberList)
    .mutation(({ ctx, input }) => importList(ctx, input)),
  queueFix: procedureFor("workQueue")
    .input(z.object({ accountId: z.uuid() }))
    .mutation(({ ctx, input }) => queueFix(ctx, input)),
  approveRefund: procedureFor("approveRefund")
    .input(z.object({ refundId: z.uuid() }))
    .mutation(({ ctx, input }) => approveRefund(ctx, input)),
  closeDonation: procedureFor("workQueue")
    .input(z.object({ hcbDonationId: z.string().max(100) }))
    .mutation(({ ctx, input }) => closeDonation(ctx, input)),
  setInvoice: procedureFor("workQueue")
    .input(z.object({ cents: z.int().min(0).max(100_000_000) }))
    .mutation(({ ctx, input }) => setInvoice(ctx, input)),
  openTaskEarly: procedureFor("workQueue")
    .input(z.object({ billId: z.uuid() }))
    .mutation(({ ctx, input }) => openTaskEarly(ctx, input)),
  setPrices: procedureFor("changePolicy")
    .input(pricesSchema)
    .mutation(({ ctx, input }) => setPrices(ctx, input)),
});
