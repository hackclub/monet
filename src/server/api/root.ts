import { adminRouter } from "~/server/api/routers/admin";
import { appsRouter } from "~/server/api/routers/apps";
import { hcbRouter, pretendRouter, setupRouter } from "~/server/api/routers/hcb";
import { membersRouter } from "~/server/api/routers/members";
import { pagesRouter } from "~/server/api/routers/pages";
import { mcpRouter, sourcesRouter } from "~/server/api/routers/requests";
import { createCallerFactory, createTRPCRouter } from "~/server/api/trpc";

export const appRouter = createTRPCRouter({
  admin: adminRouter,
  apps: appsRouter,
  hcb: hcbRouter,
  mcp: mcpRouter,
  members: membersRouter,
  pages: pagesRouter,
  pretend: pretendRouter,
  setup: setupRouter,
  sources: sourcesRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
