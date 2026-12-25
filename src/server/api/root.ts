import { adminRouter } from "~/server/api/routers/admin";
import { membersRouter } from "~/server/api/routers/members";
import { overviewRouter } from "~/server/api/routers/overview";
import { createCallerFactory, createTRPCRouter } from "~/server/api/trpc";

export const appRouter = createTRPCRouter({
  admin: adminRouter,
  members: membersRouter,
  overview: overviewRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
