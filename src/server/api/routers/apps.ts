import { z } from "zod";

import { createTRPCRouter, signedInProcedure } from "~/server/api/trpc";
import { confirmChange, declineChange } from "~/server/mcp/changes";
import { disconnectApp } from "~/server/mcp/grants";

const changeId = z.object({ id: z.uuid() });

/** Apps connected to the MCP server, and the changes they ask for. */
export const appsRouter = createTRPCRouter({
  disconnect: signedInProcedure
    .input(z.object({ clientId: z.string().min(1).max(500) }))
    .mutation(({ ctx, input }) => disconnectApp(ctx.db, ctx.viewer.id, input.clientId)),
  confirm: signedInProcedure
    .input(changeId)
    .mutation(({ ctx, input }) => confirmChange(ctx, input)),
  decline: signedInProcedure
    .input(changeId)
    .mutation(({ ctx, input }) => declineChange(ctx, input.id)),
});
