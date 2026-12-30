import { z } from "zod";

import { claimSeat, makeSetupLink } from "~/server/actions/claim";
import { answerLink, requestLink } from "~/server/actions/links";
import { atLeast } from "~/lib/roles";
import { createTRPCRouter, signedInProcedure } from "~/server/api/trpc";
import { addSource, disconnect, organizationChoices } from "~/server/hcb/connections";
import { pretendCode, setUpPretendUser } from "~/server/hcb/pretend";
import { pretendDonations } from "~/server/hcb/pretend-tables";

export const hcbRouter = createTRPCRouter({
  organizations: signedInProcedure.query(({ ctx }) => organizationChoices(ctx)),
  addSource: signedInProcedure
    .input(z.object({ organizationId: z.string().min(1).max(100) }))
    .mutation(({ ctx, input }) => addSource(ctx, input)),
  disconnect: signedInProcedure.mutation(({ ctx }) => disconnect(ctx)),
});

export const setupRouter = createTRPCRouter({
  makeLink: signedInProcedure
    .input(z.object({ accountId: z.uuid() }))
    .mutation(({ ctx, input }) => makeSetupLink(ctx, input)),
  claim: signedInProcedure
    .input(z.object({ token: z.string().max(100) }))
    .mutation(({ ctx, input }) => claimSeat(ctx, input)),
  requestLink: signedInProcedure
    .input(z.object({ email: z.email().max(254) }))
    .mutation(({ ctx, input }) => requestLink(ctx, input)),
  answerLink: signedInProcedure
    .input(
      z.object({
        requestId: z.uuid(),
        accept: z.boolean(),
        teamId: z.union([z.uuid(), z.literal("own")]).optional(),
        payer: z.enum(["sponsor", "member"]).optional(),
      }),
    )
    .mutation(({ ctx, input }) => answerLink(ctx, input)),
});

/** What the pretend HCB's own two pages do. It goes away with them at cutover. */
export const pretendRouter = createTRPCRouter({
  authorize: signedInProcedure
    .input(z.object({ challenge: z.string().min(1).max(100) }))
    .mutation(async ({ ctx, input }) => {
      const { personId, name, role } = ctx.viewer;
      await setUpPretendUser(ctx.db, { personId, name, admin: atLeast(role, "operator") });
      return { code: pretendCode(personId, input.challenge) };
    }),
  donate: signedInProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(200),
        message: z.string().max(500),
        cents: z.int().min(100).max(10_000_000),
        monthly: z.boolean(),
      }),
    )
    .mutation(async ({ ctx, input: { name, monthly, ...rest } }) => {
      await ctx.db.insert(pretendDonations).values({
        ...rest,
        donorName: name,
        // Giving again from the same link stands for the next month's charge.
        donorId: monthly ? `pretend-donor ${name}` : null,
        donatedOn: ctx.today,
      });
    }),
});
