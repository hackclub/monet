import { createTRPCRouter, signedInProcedure } from "~/server/api/trpc";
import { sampleOverview } from "~/server/sample/overview";

export const overviewRouter = createTRPCRouter({
  // Everyone sees the same invented team until build step 6 builds the pages on real records.
  get: signedInProcedure.query(() => sampleOverview),
});
