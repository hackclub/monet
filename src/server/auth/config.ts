import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { genericOAuth } from "better-auth/plugins";
import { decodeJwt } from "jose";

import { resolveRole, type Role } from "~/lib/roles";
import type { db as Database } from "~/server/db";
import * as schema from "~/server/db/schema";

export const HACKCLUB = "hackclub";
export const HACKCLUB_ISSUER = "https://auth.hackclub.com";
const DAY = 86_400;

type Options = {
  db: typeof Database;
  baseURL: string;
  secret: string;
  clientId: string | undefined;
  clientSecret: string | undefined;
  temporaryRoles?: Map<string, Role>;
  /** Only tests change this, to point at a local fake. */
  issuer?: string;
};

/** Hack Club Auth is the only way to sign in. */
export function createAuth(options: Options) {
  const { db, baseURL, secret, clientId, clientSecret, temporaryRoles = new Map() } = options;
  const issuer = options.issuer ?? HACKCLUB_ISSUER;
  return betterAuth({
    baseURL,
    secret,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    telemetry: { enabled: false },
    // Roles are read at sign-in, so sessions end after a day and pick up entitlement changes.
    session: { expiresIn: DAY, disableSessionRefresh: true },
    user: {
      additionalFields: {
        slackId: { type: "string", required: false, input: false },
        personId: { type: "string", required: false, input: false },
        role: { type: "string", required: true, defaultValue: "member", input: false },
      },
    },
    account: {
      encryptOAuthTokens: true,
      // People are matched on their Hack Club Auth ID, never on email.
      accountLinking: { enabled: false },
    },
    databaseHooks: {
      session: {
        create: {
          // Every sign-in creates a session, so this is where the role is refreshed. It cannot use
          // mapProfileToUser: better-auth drops mapped fields marked input: false, and without that
          // mark people could set their own role. Throwing here refuses the sign-in.
          before: async (session, ctx) => {
            if (!ctx) throw new Error("A session was created outside a request");
            const { internalAdapter } = ctx.context;
            const accounts = await internalAdapter.findAccounts(session.userId);
            const account = accounts.find((a) => a.providerId === HACKCLUB);
            if (!account?.idToken) throw new Error("Hack Club Auth sent no ID token");
            // better-auth verified this token's signature, issuer, audience and nonce already.
            const claims = decodeJwt(account.idToken);
            const user = await internalAdapter.findUserById(session.userId);
            if (!user) throw new Error("The user does not exist");
            const slackId = typeof claims.slack_id === "string" ? claims.slack_id : null;
            const role = resolveRole(account.accountId, claims.groups, temporaryRoles);
            const person = { name: user.name, slackId, role };
            const [saved] = await db
              .insert(schema.people)
              .values({ hcaId: account.accountId, ...person })
              .onConflictDoUpdate({ target: schema.people.hcaId, set: person })
              .returning({ id: schema.people.id });
            await internalAdapter.updateUser(session.userId, {
              slackId,
              role,
              personId: saved!.id,
            });
            // Monet never calls Hack Club Auth again, so it keeps none of the tokens.
            await internalAdapter.updateAccount(account.id, {
              idToken: null,
              accessToken: null,
              refreshToken: null,
            });
          },
        },
      },
    },
    plugins:
      clientId && clientSecret
        ? [
            genericOAuth({
              config: [
                {
                  providerId: HACKCLUB,
                  name: "Hack Club Auth",
                  discoveryUrl: `${issuer}/.well-known/openid-configuration`,
                  clientId,
                  clientSecret,
                  // Not basic_info: it also covers phone number and birthdate.
                  scopes: ["openid", "profile", "email", "slack_id", "groups"],
                  pkce: true,
                  requireIdTokenVerification: true,
                  overrideUserInfo: true,
                },
              ],
            }),
          ]
        : [],
  });
}
