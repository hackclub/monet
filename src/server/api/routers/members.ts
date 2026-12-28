import { z } from "zod";

import { PLAN_MONTHS } from "~/lib/billing/plans";
import { setPlan } from "~/server/actions/plans";
import {
  addMember,
  answerSeatRequest,
  changeSeat,
  endSeat,
  renameMember,
  setPurpose,
} from "~/server/actions/seats";
import { answerMove, moveMember, remind, setPayer } from "~/server/actions/teams";
import { createTRPCRouter, signedInProcedure } from "~/server/api/trpc";
import { memberProfile } from "~/server/views/pages";

const id = z.uuid();
const seat = z.enum(["standard", "premium"]);
const payer = z.enum(["sponsor", "member"]);

/** Each action looks up who the member belongs to and checks permission itself. */
export const membersRouter = createTRPCRouter({
  profile: signedInProcedure
    .input(z.object({ accountId: id }))
    .query(({ ctx, input }) => memberProfile(ctx, input.accountId)),
  add: signedInProcedure
    .input(
      z.object({
        email: z.email().max(254),
        name: z.string().max(100).optional(),
        purpose: z.string().max(500).optional(),
        seat,
        payer,
        self: z.boolean().optional(),
        teamId: id.optional(),
      }),
    )
    .mutation(({ ctx, input }) => addMember(ctx, input)),
  changeSeat: signedInProcedure
    .input(z.object({ accountId: id, seat }))
    .mutation(({ ctx, input }) => changeSeat(ctx, input)),
  answerSeatRequest: signedInProcedure
    .input(z.object({ requestId: id, accept: z.boolean() }))
    .mutation(({ ctx, input }) => answerSeatRequest(ctx, input)),
  end: signedInProcedure
    .input(z.object({ accountId: id, how: z.enum(["suspend", "remove"]) }))
    .mutation(({ ctx, input }) => endSeat(ctx, input)),
  remind: signedInProcedure
    .input(z.object({ accountId: id }))
    .mutation(({ ctx, input }) => remind(ctx, input)),
  setPayer: signedInProcedure
    .input(z.object({ accountId: id, payer, sourceId: id.optional() }))
    .mutation(({ ctx, input }) => setPayer(ctx, input)),
  setPurpose: signedInProcedure
    .input(z.object({ accountId: id, purpose: z.string().max(500) }))
    .mutation(({ ctx, input }) => setPurpose(ctx, input)),
  rename: signedInProcedure
    .input(z.object({ accountId: id, name: z.string().max(100) }))
    .mutation(({ ctx, input }) => renameMember(ctx, input)),
  setPlan: signedInProcedure
    .input(
      z.object({
        accountId: id,
        how: z.union([z.enum(["each_month", "donation"]), z.literal(PLAN_MONTHS)]),
      }),
    )
    .mutation(({ ctx, input }) => setPlan(ctx, input)),
  move: signedInProcedure
    .input(z.object({ accountId: id, toTeamId: id }))
    .mutation(({ ctx, input }) => moveMember(ctx, input)),
  answerMove: signedInProcedure
    .input(z.object({ moveId: id, accept: z.boolean() }))
    .mutation(({ ctx, input }) => answerMove(ctx, input)),
});
