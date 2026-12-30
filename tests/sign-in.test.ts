// Runs the whole sign-in against a local fake of Hack Club Auth. Needs `docker compose up -d`.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { getIP } from "better-auth/api";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import postgres from "postgres";

import { createAuth } from "../src/server/auth/config";
import * as schema from "../src/server/db/schema";

const URL_BASE = "postgresql://monet:local-development-only@127.0.0.1:5433";
const NAME = `monet_test_${process.pid}`;
const BASE = "http://localhost:3000";

const admin = postgres(`${URL_BASE}/monet`, { max: 1 });
let sql: postgres.Sql;
let server: ReturnType<typeof Bun.serve>;
let auth: ReturnType<typeof createAuth>;
let claims: Record<string, unknown> = {};
let nonce: string | null = null;

beforeAll(async () => {
  await admin.unsafe(`CREATE DATABASE ${NAME}`);
  sql = postgres(`${URL_BASE}/${NAME}`, { max: 2 });
  const db = drizzle(sql, { schema });
  await migrate(db, { migrationsFolder: "drizzle" });

  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "test", alg: "RS256", use: "sig" };
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const { pathname, origin } = new URL(request.url);
      if (pathname === "/.well-known/openid-configuration")
        return Response.json({
          issuer: origin,
          authorization_endpoint: `${origin}/oauth/authorize`,
          token_endpoint: `${origin}/oauth/token`,
          userinfo_endpoint: `${origin}/oauth/userinfo`,
          jwks_uri: `${origin}/keys`,
          id_token_signing_alg_values_supported: ["RS256"],
        });
      if (pathname === "/keys") return Response.json({ keys: [jwk] });
      if (pathname === "/oauth/token") {
        const idToken = await new SignJWT({ ...claims, ...(nonce && { nonce }) })
          .setProtectedHeader({ alg: "RS256", kid: "test" })
          .setIssuer(origin)
          .setAudience("client")
          .setIssuedAt()
          .setExpirationTime("5m")
          .sign(privateKey);
        return Response.json({
          access_token: "plain-access-token",
          token_type: "Bearer",
          expires_in: 3600,
          id_token: idToken,
        });
      }
      return new Response(null, { status: 404 });
    },
  });
  auth = createAuth({
    db: db as never,
    baseURL: BASE,
    secret: "test-secret-that-is-long-enough-1234",
    clientId: "client",
    clientSecret: "secret",
    temporaryRoles: new Map([["ident!kit", "operator"]]),
    issuer: `http://127.0.0.1:${server.port}`,
  });
});

afterAll(async () => {
  await server?.stop(true);
  await sql?.end();
  await admin.unsafe(`DROP DATABASE IF EXISTS ${NAME}`);
  await admin.end();
});

const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

async function signIn(
  profile: Record<string, unknown>,
  result = "code=abc",
  /** What the page adds when an app sent the person there. */
  oauthQuery?: string,
) {
  claims = { email_verified: true, ...profile };
  const start = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify({
        provider: "hackclub",
        callbackURL: "/",
        errorCallbackURL: "/sign-in",
        ...(oauthQuery && { oauth_query: oauthQuery }),
      }),
    }),
  );
  const authorize = new URL(((await start.json()) as { url: string }).url);
  nonce = authorize.searchParams.get("nonce");
  const callback = await auth.handler(
    new Request(
      `${BASE}/api/auth/callback/hackclub?${result}&state=${authorize.searchParams.get("state")}`,
      { headers: { cookie: cookiesOf(start), accept: "text/html" } },
    ),
  );
  const session = await auth.api.getSession({
    headers: new Headers({ cookie: cookiesOf(callback) }),
  });
  return { authorize, callback, session };
}

const robin = {
  sub: "ident!robin",
  email: "robin@example.org",
  name: "Robin Vale",
  slack_id: "U0ROBIN",
  groups: ["claude-sponsor"],
};

test("someone signs in with Hack Club Auth and gets their role", async () => {
  const { authorize, session } = await signIn(robin);
  expect(authorize.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/callback/hackclub`);
  expect(authorize.searchParams.get("scope")).toBe("openid profile email slack_id groups");
  expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
  expect(session?.user).toMatchObject({ name: "Robin Vale", slackId: "U0ROBIN", role: "sponsor" });
});

test("no Hack Club Auth tokens are kept", async () => {
  expect([
    ...(await sql`SELECT account_id, access_token, refresh_token, id_token FROM account`),
  ]).toEqual([
    { account_id: "ident!robin", access_token: null, refresh_token: null, id_token: null },
  ]);
});

test("losing an entitlement lowers the role at the next sign-in", async () => {
  const { session } = await signIn({ ...robin, groups: [] });
  expect(session?.user.role).toBe("member");
  expect((await sql`SELECT count(*)::int AS n FROM "user"`)[0]?.n).toBe(1);
});

test("a different Hack Club Auth ID with the same email does not take over the account", async () => {
  const { callback, session } = await signIn({ ...robin, sub: "ident!other" });
  expect(callback.headers.get("location")).toContain("error=");
  expect(session).toBeNull();
});

test("nobody can sign up with a password or set their own role", async () => {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify({ email: "a@b.co", password: "12345678", name: "A", role: "owner" }),
    }),
  );
  expect(response.ok).toBe(false);
});

test("a signed-in person cannot change their own role", async () => {
  const { callback } = await signIn({ ...robin, groups: [] });
  const cookie = cookiesOf(callback);
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/update-user`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE, cookie },
      body: JSON.stringify({ name: "Robin", role: "owner" }),
    }),
  );
  expect(response.ok).toBe(false);
  const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
  expect(session?.user.role).toBe("member");
});

test("the temporary list gives a role to someone with no entitlements", async () => {
  const { session } = await signIn({ sub: "ident!kit", email: "kit@example.com", name: "Kit" });
  expect(session?.user.role).toBe("operator");
});

test("each Hack Club account has one person, kept up to date at every sign-in", async () => {
  const ash = { sub: "ident!ash", email: "ash@example.com", name: "Ash" };
  const first = await signIn(ash);
  const again = await signIn({ ...ash, name: "Ash Moss", groups: ["claude-sponsor"] });
  expect(again.session?.user.personId).toBe(first.session!.user.personId!);
  const rows = await sql`select id, name, role from people where hca_id = 'ident!ash'`;
  expect([...rows]).toEqual([
    { id: first.session!.user.personId!, name: "Ash Moss", role: "sponsor" },
  ]);
});

test("signing in connects a seat on the same email, but only if the email is verified", async () => {
  const [sponsor] = await sql`select id from people where hca_id = 'ident!robin'`;
  const [team] =
    await sql`insert into teams (sponsor_id, name) values (${sponsor!.id}, 'T') returning id`;
  const [standIn] = await sql`insert into people (name) values ('Moss') returning id`;
  const [seat] = await sql`insert into claude_accounts (person_id, claude_email, status, seat)
    values (${standIn!.id}, 'moss@example.com', 'active', 'standard') returning id`;
  await sql`insert into memberships (team_id, account_id, payer_id)
    values (${team!.id}, ${seat!.id}, ${standIn!.id})`;
  const holder = async () => (await sql`select person_id from claude_accounts`)[0]!.person_id;

  const moss = { sub: "ident!moss", email: "Moss@example.com", name: "Moss" };
  const first = await signIn({ ...moss, email_verified: false });
  expect(first.session).not.toBeNull();
  expect(await holder()).toBe(standIn!.id);
  const again = await signIn(moss);
  expect(await holder()).toBe(again.session!.user.personId);
});

test("someone Hack Club Auth turns away gets no session and lands on the sign-in page", async () => {
  const { callback, session } = await signIn(robin, "error=access_denied");
  expect(callback.headers.get("location")).toMatch(/\/sign-in\?error=access_denied/);
  expect(session).toBeNull();
});

test("signing in for an app goes on to the page that asks about it", async () => {
  const registered = await auth.handler(
    new Request(`${BASE}/api/auth/oauth2/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Test app",
        redirect_uris: ["https://claude.example.org/callback"],
        token_endpoint_auth_method: "none",
      }),
    }),
  );
  const { client_id } = (await registered.json()) as { client_id: string };
  const query = new URLSearchParams({
    client_id,
    redirect_uri: "https://claude.example.org/callback",
    response_type: "code",
    scope: "openid monet:read",
    code_challenge: "x".repeat(43),
    code_challenge_method: "S256",
  });
  const asked = await auth.handler(new Request(`${BASE}/api/auth/oauth2/authorize?${query}`));
  const page = new URL(asked.headers.get("location")!, BASE);
  expect(page.pathname).toBe("/oauth/sign-in");
  const { callback } = await signIn(robin, "code=abc", page.search.slice(1));
  const next = new URL(callback.headers.get("location")!, BASE);
  expect(next.pathname).toBe("/oauth/consent");
  expect(next.searchParams.get("client_id")).toBe(client_id);
});

test("sign-in limits count per visitor, and nobody can pick their own address", () => {
  const visitor = (headers: Record<string, string>) =>
    getIP(new Request(BASE, { headers }), auth.options);
  expect(visitor({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" })).toBe(
    "203.0.113.7",
  );
  // Without Cloudflare's header, tests fall back to localhost.
  expect(visitor({ "x-forwarded-for": "198.51.100.1" })).toBe("127.0.0.1");
});
