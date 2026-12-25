import "server-only";

import { createHydrationHelpers } from "@trpc/react-query/rsc";
import { cache } from "react";

import { createTRPCContext } from "~/server/api/context";
import { createCaller, type AppRouter } from "~/server/api/root";
import { createQueryClient } from "./query-client";

export const { trpc: api, HydrateClient } = createHydrationHelpers<AppRouter>(
  createCaller(cache(createTRPCContext)),
  cache(createQueryClient),
);
