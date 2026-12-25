import { createTRPCRouter, signedInProcedure } from "~/server/api/trpc";
import { sampleOverview } from "~/server/sample/overview";

export const overviewRouter = createTRPCRouter({
  // Everyone sees the same invented team until build step 5 adds real records.
  get: signedInProcedure.query(() => sampleOverview),
});
