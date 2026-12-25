import { eq } from "drizzle-orm";
import { z } from "zod";

import { authorize } from "~/server/api/trpc";
import { mcpRequests } from "~/server/db/schema";
import { audit, enqueue, inTransaction, refuse, type ActionContext } from "./core";

// These are shown as links, so nothing but https gets in.
const link = z.url({ protocol: /^https$/ }).max(500);
export const mcpRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  url: link,
  owner: z.string().trim().min(1).max(120),
  auth: z.enum(["none", "oauth", "key"]),
  repoUrl: link.optional(),
  dataAccess: z.string().trim().min(1).max(1000),
});

export function requestMcp(ctx: ActionContext, input: z.infer<typeof mcpRequestSchema>) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    authorize(viewer, "requestOrgMcp");
    const [request] = await tx
      .insert(mcpRequests)
      .values({ ...input, requesterId: viewer.personId })
      .returning();
    await audit(scope, { action: "mcp.ask", target: request!.id, after: input });
    return { id: request!.id };
  });
}

/** Operators may decline. Only an owner can approve, since only they can add it in Claude. */
export function answerMcp(ctx: ActionContext, input: { requestId: string; accept: boolean }) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    authorize(viewer, input.accept ? "approveOrgMcp" : "workQueue");
    const byId = eq(mcpRequests.id, input.requestId);
    const [request] = await tx.select().from(mcpRequests).where(byId).for("update");
    if (!request) return refuse("noSuchRequest", "NOT_FOUND");
    if (request.status !== "waiting") refuse("alreadyAnswered");
    const status = input.accept ? "approved" : "declined";
    await tx.update(mcpRequests).set({ status, reviewerId: viewer.personId }).where(byId);
    await enqueue(tx, {
      channel: "slack",
      key: `mcp:${request.id}`,
      payload: { to: request.requesterId, notice: `mcp_${status}`, name: request.name },
    });
    await audit(scope, { action: `mcp.${status}`, target: request.id });
    return { status } as const;
  });
}
