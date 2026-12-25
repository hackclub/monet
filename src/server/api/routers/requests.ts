import { z } from "zod";

import { answerMcp, mcpRequestSchema, requestMcp } from "~/server/actions/mcp";
import { updateSource } from "~/server/actions/money";
import { createTRPCRouter, procedureFor, signedInProcedure } from "~/server/api/trpc";

export const mcpRouter = createTRPCRouter({
  request: procedureFor("requestOrgMcp")
    .input(mcpRequestSchema)
    .mutation(({ ctx, input }) => requestMcp(ctx, input)),
  answer: procedureFor("workQueue")
    .input(z.object({ requestId: z.uuid(), accept: z.boolean() }))
    .mutation(({ ctx, input }) => answerMcp(ctx, input)),
});

export const sourcesRouter = createTRPCRouter({
  update: signedInProcedure
    .input(
      z.object({
        sourceId: z.uuid(),
        rank: z.union([z.literal(1), z.literal(2), z.null()]),
        autopay: z.boolean(),
        monthlyCapCents: z.int().min(0).max(10_000_000).nullable(),
      }),
    )
    .mutation(({ ctx, input }) => updateSource(ctx, input)),
});
