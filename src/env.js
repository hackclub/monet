import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

const production = process.env.NODE_ENV === "production";
/** Optional in development, so the sample pages open before sign-in is set up. */
const requiredInProduction = production ? z.string().min(1) : z.string().min(1).optional();

export const env = createEnv({
  server: {
    DATABASE_URL: z.url(),
    BETTER_AUTH_URL: z.url(),
    BETTER_AUTH_SECRET: z.string().min(32),
    HACKCLUB_CLIENT_ID: requiredInProduction,
    HACKCLUB_CLIENT_SECRET: requiredInProduction,
    TEMPORARY_ROLES: z.string().optional(),
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  },
  client: {},
  experimental__runtimeEnv: {},
  // The build needs no secrets. The server checks them when it starts, in instrumentation.ts.
  skipValidation: process.env.NEXT_PHASE === "phase-production-build",
  emptyStringAsUndefined: true,
});
