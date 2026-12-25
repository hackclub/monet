import "server-only";

import { headers } from "next/headers";
import { cache } from "react";

import { env } from "~/env";
import { db } from "~/server/db";
import { createAuth } from "./config";

type Auth = ReturnType<typeof createAuth>;
let current: Auth | undefined;

export const signInReady = () => Boolean(env.HACKCLUB_CLIENT_ID && env.HACKCLUB_CLIENT_SECRET);

/** Built on first use, so building the app needs no secrets and no network. */
export function getAuth(): Auth {
  if (current) return current;
  const auth = createAuth({
    db,
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    clientId: env.HACKCLUB_CLIENT_ID,
    clientSecret: env.HACKCLUB_CLIENT_SECRET,
  });
  current = auth;
  // If Hack Club Auth is down during setup, the next request tries again.
  auth.$context.catch(() => {
    if (current === auth) current = undefined;
  });
  return auth;
}

export const getSession = cache(async () => getAuth().api.getSession({ headers: await headers() }));
