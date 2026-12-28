import { createTRPCRouter, procedureFor, signedInProcedure } from "~/server/api/trpc";
import * as pages from "~/server/views/pages";

/** What each page shows. The signed-in ones return only the viewer's own team, seat and bills. */
export const pagesRouter = createTRPCRouter({
  overview: signedInProcedure.query(({ ctx }) => pages.overviewPage(ctx)),
  team: signedInProcedure.query(({ ctx }) => pages.teamPage(ctx)),
  billing: signedInProcedure.query(({ ctx }) => pages.billingPage(ctx)),
  mcpServers: signedInProcedure.query(({ ctx }) => pages.mcpServersPage(ctx)),
  activity: signedInProcedure.query(({ ctx }) => pages.activityPage(ctx)),
  admin: procedureFor("workQueue").query(({ ctx }) => pages.adminPage(ctx)),
  waiting: procedureFor("workQueue").query(({ ctx }) => pages.waitingCounts(ctx)),
  queue: procedureFor("workQueue").query(({ ctx }) => pages.queuePage(ctx)),
  members: procedureFor("workQueue").query(({ ctx }) => pages.membersPage(ctx)),
  mcpRequests: procedureFor("workQueue").query(({ ctx }) => pages.mcpRequestsPage(ctx)),
});
