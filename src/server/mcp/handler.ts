import { requireMcpAuth } from "@better-auth/mcp";
import {
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  type AuthInfo,
} from "@modelcontextprotocol/server";

import { READ } from "~/lib/app-scopes";
import { dayInNewYork } from "~/lib/format";
import type { createAuth } from "~/server/auth/config";
import type { Db } from "~/server/db";
import { mcpAddress, readGrant, type Grant } from "./grants";
import { createMcpServer } from "./server";

type Options = {
  auth: ReturnType<typeof createAuth>;
  db: Db;
  baseURL: string;
  /** Tests set it. */
  today?: () => string;
};

/** Answers one MCP request. The token says who it is, and the database says if that still holds. */
export function createMcpEndpoint({ auth, db, baseURL, today }: Options) {
  const resource = mcpAddress(baseURL);
  const metadata = getOAuthProtectedResourceMetadataUrl(new URL(resource));
  const grants = new WeakMap<AuthInfo, Grant>();
  const mcp = createMcpHandler(({ authInfo }) => {
    const grant = authInfo && grants.get(authInfo);
    if (!grant) throw new Error("An MCP request had no grant");
    return createMcpServer({
      db,
      baseURL,
      grant,
      today: today?.() ?? dayInNewYork(new Date()),
    });
  });
  return requireMcpAuth(
    auth,
    async (request, claims) => {
      const grant = await readGrant(db, claims);
      if (!grant)
        return Response.json(
          { jsonrpc: "2.0", error: { code: -32001, message: "Connect this app again." }, id: null },
          {
            status: 401,
            headers: {
              "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${metadata}"`,
            },
          },
        );
      // The token itself is left out, since nothing past this point needs it.
      const authInfo: AuthInfo = {
        token: "",
        clientId: grant.clientId,
        scopes: String(claims.scope).split(" "),
        expiresAt: claims.exp,
        resource: new URL(resource),
      };
      grants.set(authInfo, grant);
      return mcp.fetch(request, { authInfo });
    },
    { resource, requiredScopes: [READ] },
  );
}
