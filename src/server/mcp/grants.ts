// Which apps may use the MCP server as whom.
import type { OAuthProviderExtension } from "@better-auth/oauth-provider";
import { and, desc, eq, isNull } from "drizzle-orm";

import { READ, WRITE } from "~/lib/app-scopes";
import type { Viewer } from "~/server/api/trpc";
import type { Db } from "~/server/db";
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  user,
} from "~/server/db/schema";

export const mcpAddress = (baseURL: string) => new URL("/api/mcp", baseURL).href;

/** The claim in every access token that names the consent it came from. */
const GRANT = "monet_grant";
/** Roles are only read at sign-in, so an app cannot go on for longer than this without one. */
const SIGN_IN_AGAIN_DAYS = 7;

async function findConsent(db: Db, userId: string, clientId: string) {
  const [consent] = await db
    .select()
    .from(oauthConsent)
    .where(
      and(
        eq(oauthConsent.userId, userId),
        eq(oauthConsent.clientId, clientId),
        isNull(oauthConsent.referenceId),
      ),
    );
  return consent;
}

/** A consent that was deleted never comes back with the same ID, so its tokens stay dead. */
export const grantClaim = (db: Db): OAuthProviderExtension => ({
  claims: {
    accessToken: async ({ user: owner, client, scopes }) => {
      const consent = owner && (await findConsent(db, owner.id, client.clientId));
      if (!consent || !scopes.every((scope) => consent.scopes.includes(scope)))
        throw new Error("The app has to be approved again");
      return { [GRANT]: consent.id };
    },
  },
});

export type Grant = {
  viewer: Viewer;
  clientId: string;
  canWrite: boolean;
  /** Set when Monet has not heard from Hack Club Auth about this person for too long. */
  signInAgain: boolean;
};

/** Looks everything up again on each request, so disconnecting an app works right away. */
export async function readGrant(db: Db, claims: Record<string, unknown>): Promise<Grant | null> {
  const { sub, azp, scope, [GRANT]: grant } = claims;
  if (typeof sub !== "string" || typeof azp !== "string" || typeof scope !== "string") return null;
  const [consent, [person], [client]] = await Promise.all([
    findConsent(db, sub, azp),
    db.select().from(user).where(eq(user.id, sub)),
    db.select().from(oauthClient).where(eq(oauthClient.clientId, azp)),
  ]);
  if (!consent || consent.id !== grant || !person?.personId || !client || client.disabled)
    return null;
  const allowed = scope.split(" ").filter((s) => consent.scopes.includes(s));
  if (!allowed.includes(READ)) return null;
  const age = Date.now() - (person.signedInAt?.getTime() ?? 0);
  return {
    viewer: { id: person.id, personId: person.personId, name: person.name, role: person.role },
    clientId: azp,
    canWrite: allowed.includes(WRITE),
    signInAgain: age > SIGN_IN_AGAIN_DAYS * 86_400_000,
  };
}

/** Where an app sends people back to. Its name is only what it calls itself, so this is shown too. */
export function returnsTo(uris: readonly string[]) {
  const hosts = uris.flatMap((uri) => {
    const url = URL.parse(uri);
    return url ? [url.host || url.protocol] : [];
  });
  return [...new Set(hosts)].join(", ");
}

export async function readConnections(db: Db, userId: string) {
  const rows = await db
    .select({ consent: oauthConsent, client: oauthClient })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.createdAt));
  return rows.map(({ consent, client }) => ({
    clientId: client.clientId,
    name: client.name,
    returnsTo: returnsTo(client.redirectUris),
    canWrite: consent.scopes.includes(WRITE),
  }));
}
export type Connection = Awaited<ReturnType<typeof readConnections>>[number];

export const disconnectApp = (db: Db, userId: string, clientId: string) =>
  db.transaction(async (tx) => {
    for (const table of [oauthAccessToken, oauthRefreshToken, oauthConsent])
      await tx.delete(table).where(and(eq(table.userId, userId), eq(table.clientId, clientId)));
  });
