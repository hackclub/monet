import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";

import { decide, type Action, type Target } from "~/lib/permissions";
import type { Role } from "~/lib/roles";
import type { Db } from "~/server/db";

/** `personId` is the viewer's row in `people`, which seats, teams and bills point to. */
export type Viewer = { id: string; personId: string; name: string; role: Role };
/** `today` is a calendar day in New York. Tests set it. */
export type Context = { viewer: Viewer | null; db: Db; today: string; via: "web" | "mcp" };

const t = initTRPC.context<Context>().create({
  transformer: superjson,
  errorFormatter: ({ shape, error }) => ({
    ...shape,
    data: {
      ...shape.data,
      zodError: error.cause instanceof ZodError ? error.cause.flatten() : null,
    },
  }),
});

export const createCallerFactory = t.createCallerFactory;
export const createTRPCRouter = t.router;

/** The base for everything. There is no public procedure on purpose. */
export const signedInProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.viewer) throw new TRPCError({ code: "UNAUTHORIZED" });
  return next({ ctx: { viewer: ctx.viewer } });
});

/**
 * Stops the request if the viewer may not do this. Returns "ask" when someone else must accept
 * first, so the caller has to handle that. Look the target up on the server, never from input.
 */
export function authorize(viewer: Viewer, action: Action, target?: Target): "allow" | "ask" {
  const decision = decide(viewer.role, action, target);
  if (decision === "deny") throw new TRPCError({ code: "FORBIDDEN" });
  return decision;
}

/** For actions that depend only on the viewer's role, such as working the queue. */
export const procedureFor = (action: Action) =>
  signedInProcedure.use(({ ctx, next }) => {
    if (authorize(ctx.viewer, action) !== "allow") throw new TRPCError({ code: "FORBIDDEN" });
    return next();
  });
