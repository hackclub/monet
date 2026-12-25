import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import { sampleOverview } from "~/server/sample/overview";

export const overviewRouter = createTRPCRouter({
  get: publicProcedure.query(() => sampleOverview),
});
