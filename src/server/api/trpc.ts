import { initTRPC } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";

// Build step 2 adds the Hack Club Auth session here, and step 5 adds the database.
export const createTRPCContext = async (opts: { headers: Headers }) => opts;

const t = initTRPC.context<typeof createTRPCContext>().create({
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

/** No sign-in check. Only sample data may use this. */
export const publicProcedure = t.procedure;
