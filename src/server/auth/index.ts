import "server-only";

import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { env } from "~/env";
import { PAGES, type PagePath } from "~/lib/pages";
import { atLeast, parseTemporaryRoles, type Role } from "~/lib/roles";
import type { Viewer } from "~/server/api/trpc";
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
    temporaryRoles: parseTemporaryRoles(env.TEMPORARY_ROLES),
  });
  current = auth;
  // If Hack Club Auth is down during setup, the next request tries again.
  auth.$context.catch(() => {
    if (current === auth) current = undefined;
  });
  return auth;
}

/** Who is signed in, or null. Read once per request. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  // First, so that building the app stops here instead of asking for settings it does not have.
  const sent = await headers();
  const session = await getAuth().api.getSession({ headers: sent });
  if (!session) return null;
  const { id, name, role, personId } = session.user;
  // Only a session from before people had their own table lacks this. Signing in again fixes it.
  if (!personId) return null;
  return { id, personId, name, role: role as Role };
});

/**
 * Every page calls this itself. A layout is not enough, because it does not run again when
 * someone moves between pages. Pages someone may not open look like they do not exist.
 */
export async function requirePage(path: PagePath): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  if (!atLeast(viewer.role, PAGES[path].minimum)) notFound();
  return viewer;
}
