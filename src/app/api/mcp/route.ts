import { env } from "~/env";
import { getAuth } from "~/server/auth";
import { db } from "~/server/db";
import { createMcpEndpoint } from "~/server/mcp/handler";

let endpoint: { auth: ReturnType<typeof getAuth>; handle: ReturnType<typeof createMcpEndpoint> };

export function POST(request: Request) {
  const auth = getAuth();
  // Sign-in starts over if Hack Club Auth was down, so this follows it.
  if (endpoint?.auth !== auth)
    endpoint = { auth, handle: createMcpEndpoint({ auth, db, baseURL: env.BETTER_AUTH_URL }) };
  return endpoint.handle(request);
}
