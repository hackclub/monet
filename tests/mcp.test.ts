// Connects an app to the MCP server and uses it, the way Claude does. Needs `docker compose up -d`.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { createHash, createHmac } from "node:crypto";

import { copy } from "../src/lib/copy";
import type { Role } from "../src/lib/roles";
import { createCaller } from "../src/server/api/root";
import { createAuth } from "../src/server/auth/config";
import type { Db } from "../src/server/db";
import {
  auditLog,
  bills,
  claudeAccounts,
  mcpChanges,
  mcpRequests,
  memberships,
  outbox,
  seatTasks,
  session,
  user,
} from "../src/server/db/schema";
import { createMcpEndpoint } from "../src/server/mcp/handler";
import { seed } from "../src/server/sample/seed";
import { createDatabase } from "./database";

const TODAY = "2027-01-13";
const BASE = "http://localhost:3000";
const SECRET = "test-secret-that-is-long-enough-1234";
const BACK = "https://claude.example.org/callback";
const ALL = "openid monet:read monet:write offline_access";

let database: Awaited<ReturnType<typeof createDatabase>>;
let db: Db;
let ids: Record<string, string>;
let today = TODAY;
let auth: ReturnType<typeof createAuth>;
let endpoint: ReturnType<typeof createMcpEndpoint>;

beforeAll(async () => {
  database = await createDatabase("mcp");
  db = database.db;
});
beforeEach(async () => {
  today = TODAY;
  await database.truncate();
  ids = await seed(db, TODAY);
  // Emptying the tables also removed the row better-auth makes for the server when it starts.
  auth = createAuth({
    db,
    baseURL: BASE,
    secret: SECRET,
    clientId: undefined,
    clientSecret: undefined,
  });
  endpoint = createMcpEndpoint({ auth, db, baseURL: BASE, today: () => today });
});
afterAll(() => database?.drop());

/** Someone with a session in their browser. */
async function browser(name: string, role: Role) {
  const id = `user ${name}`;
  const token = `session-${ids[name]}`;
  const now = new Date();
  await db.insert(user).values({
    id,
    name,
    role,
    email: `${ids[name]}@example.org`,
    personId: ids[name]!,
    signedInAt: now,
  });
  await db
    .insert(session)
    .values({ id: token, token, userId: id, expiresAt: new Date(now.getTime() + 3_600_000) });
  const signature = createHmac("sha256", SECRET).update(token).digest("base64");
  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}

const send = (path: string, init: RequestInit = {}) =>
  auth.handler(new Request(path.startsWith("http") ? path : `${BASE}${path}`, init));
const json = (body: unknown, cookie?: string): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", origin: BASE, ...(cookie && { cookie }) },
  body: JSON.stringify(body),
});

type Tokens = { access_token: string; refresh_token?: string; scope: string };
const VERIFIER = "a-verifier-that-is-long-enough-to-be-allowed-by-pkce";

/** Registers an app, says yes to it, and returns its tokens. */
async function connect(name: string, role: Role, allow = ALL) {
  const cookie = await browser(name, role);
  const registered = await send(
    "/api/auth/oauth2/register",
    json({ client_name: "Test app", redirect_uris: [BACK], token_endpoint_auth_method: "none" }),
  );
  const { client_id: clientId } = (await registered.json()) as { client_id: string };
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: BACK,
    response_type: "code",
    scope: ALL,
    state: "state",
    code_challenge: createHash("sha256").update(VERIFIER).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${BASE}/api/mcp`,
  });
  const asked = await send(`/api/auth/oauth2/authorize?${query}`, { headers: { cookie } });
  const consentPage = new URL(asked.headers.get("location")!, BASE);
  expect(consentPage.pathname).toBe("/oauth/consent");
  const answered = await send(
    "/api/auth/oauth2/consent",
    json({ accept: true, scope: allow, oauth_query: consentPage.search.slice(1) }, cookie),
  );
  const { url } = (await answered.json()) as { url: string };
  const token = (body: Record<string, string>) =>
    send("/api/auth/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, resource: `${BASE}/api/mcp`, ...body }),
    });
  const response = await token({
    grant_type: "authorization_code",
    code: new URL(url).searchParams.get("code")!,
    redirect_uri: BACK,
    code_verifier: VERIFIER,
  });
  const tokens = (await response.json()) as Tokens;
  return { ...mcp(tokens.access_token), tokens, token, clientId, cookie };
}

/** Speaks to the MCP server with a token. */
function mcp(accessToken: string) {
  const post = (method: string, params: object = {}) =>
    endpoint(
      new Request(`${BASE}/api/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
    );
  const result = async (method: string, params?: object) => {
    const body = await (await post(method, params)).text();
    const line = body.startsWith("{") ? body : body.match(/^data: (.+)$/m)![1]!;
    return (JSON.parse(line) as { result: Record<string, unknown> }).result;
  };
  const tools = async () =>
    ((await result("tools/list")).tools as { name: string }[]).map((tool) => tool.name);
  const call = async (name: string, args: object = {}) => {
    const { content, isError } = (await result("tools/call", { name, arguments: args })) as {
      content: { text: string }[];
      isError?: boolean;
    };
    const { text } = content[0]!;
    const data = text.startsWith("{") ? JSON.parse(text) : {};
    return { text, isError: isError ?? false, data };
  };
  return { post, tools, call };
}

const web = (name: string, role: Role) =>
  createCaller({
    viewer: { id: `user ${name}`, personId: ids[name]!, name, role },
    db,
    today,
    via: "web",
  });
const seatOf = async (name: string) => {
  const [row] = await db
    .select()
    .from(claudeAccounts)
    .where(eq(claudeAccounts.personId, ids[name]!));
  return row!;
};
const changeId = async () => (await db.select().from(mcpChanges))[0]!.id;
const counts = () =>
  Promise.all([bills, memberships, seatTasks, outbox, auditLog].map((table) => db.$count(table)));

describe("connecting", () => {
  test("a request without a token says where to sign in", async () => {
    const response = await endpoint(new Request(`${BASE}/api/mcp`, { method: "POST", body: "{}" }));
    expect(response.status).toBe(401);
    const metadata = `${BASE}/.well-known/oauth-protected-resource/api/mcp`;
    expect(response.headers.get("www-authenticate")).toContain(metadata);
    expect(await (await send(metadata)).json()).toMatchObject({
      resource: `${BASE}/api/mcp`,
      scopes_supported: ["monet:read", "monet:write"],
    });
  });

  test("someone who is not signed in is sent to sign in first", async () => {
    const { clientId } = await connect("Theo Lind", "member");
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: BACK,
      response_type: "code",
      scope: ALL,
      code_challenge: "x".repeat(43),
      code_challenge_method: "S256",
    });
    const response = await send(`/api/auth/oauth2/authorize?${query}`);
    expect(response.headers.get("location")).toContain("/oauth/sign-in?");
  });

  test("the tools follow the role", async () => {
    const everyone = [
      "get_my_seat",
      "list_my_bills",
      "list_org_mcps",
      "request_seat_change",
      "set_member_funding",
      "request_org_mcp",
      "confirm_change",
    ];
    const sponsor = [...everyone, "list_team", "add_member", "move_member"];
    const operator = [...sponsor, "list_queue", "get_org_stats", "complete_task"];
    expect((await (await connect("Theo Lind", "member")).tools()).toSorted()).toEqual(
      everyone.toSorted(),
    );
    expect((await (await connect("Robin Vale", "sponsor")).tools()).toSorted()).toEqual(
      sponsor.toSorted(),
    );
    expect((await (await connect("Marlow Dean", "operator")).tools()).toSorted()).toEqual(
      operator.toSorted(),
    );
  });

  test("an app that may only look has no tools that ask for changes", async () => {
    const app = await connect("Robin Vale", "sponsor", "openid monet:read");
    expect((await app.tools()).toSorted()).toEqual(
      ["get_my_seat", "list_my_bills", "list_org_mcps", "list_team"].toSorted(),
    );
    expect(app.tokens.refresh_token).toBeUndefined();
  });

  test("disconnecting works right away, and refreshing does not bring it back", async () => {
    const app = await connect("Theo Lind", "member");
    const [connected] = (await web("Theo Lind", "member").pages.mcpServers()).apps;
    expect(connected).toEqual({
      clientId: app.clientId,
      name: "Test app",
      returnsTo: "claude.example.org",
      canWrite: true,
    });
    // Someone else cannot disconnect it.
    await web("Robin Vale", "sponsor").apps.disconnect({ clientId: app.clientId });
    expect((await app.post("tools/list")).status).toBe(200);
    await web("Theo Lind", "member").apps.disconnect({ clientId: app.clientId });
    expect((await app.post("tools/list")).status).toBe(401);
    const refreshed = await app.token({
      grant_type: "refresh_token",
      refresh_token: app.tokens.refresh_token!,
    });
    expect(refreshed.ok).toBe(false);
  });

  test("a refreshed token keeps working", async () => {
    const app = await connect("Theo Lind", "member");
    const response = await app.token({
      grant_type: "refresh_token",
      refresh_token: app.tokens.refresh_token!,
    });
    const { access_token: next } = (await response.json()) as Tokens;
    expect((await mcp(next).call("get_my_seat")).data.seat.name).toBe("Theo Lind");
  });

  test("a lower role applies right away, and a week without signing in stops everything", async () => {
    const app = await connect("Robin Vale", "sponsor");
    const person = eq(user.id, "user Robin Vale");
    await db.update(user).set({ role: "member" }).where(person);
    expect(await app.tools()).not.toContain("list_team");
    const old = new Date(Date.now() - 8 * 86_400_000);
    await db.update(user).set({ signedInAt: old }).where(person);
    expect(await app.call("get_my_seat")).toMatchObject({
      isError: true,
      text: copy.apps.tools.signInAgain(BASE),
    });
  });

  test("a session cookie does not open the MCP server, and a token does not open the website", async () => {
    const { cookie, tokens } = await connect("Theo Lind", "member");
    const response = await endpoint(
      new Request(`${BASE}/api/mcp`, { method: "POST", headers: { cookie }, body: "{}" }),
    );
    expect(response.status).toBe(401);
    const headers = new Headers({ authorization: `Bearer ${tokens.access_token}` });
    expect(await auth.api.getSession({ headers })).toBeNull();
  });
});

describe("looking", () => {
  test("people see their own seat and bills", async () => {
    const app = await connect("Theo Lind", "member");
    expect((await app.call("get_my_seat")).data).toMatchObject({
      seat: { name: "Theo Lind", paidBy: "Robin Vale" },
      monthlyDollars: { standard: 8, premium: 40 },
    });
    expect((await app.call("list_my_bills")).data.bills).toEqual([]);
  });

  test("a sponsor sees only their own team", async () => {
    const app = await connect("Sage Moreau", "sponsor");
    const { members } = (await app.call("list_team")).data;
    expect(members).toHaveLength(4);
    expect(JSON.stringify(members)).not.toContain("Theo Lind");
    expect(await app.call("list_team", { everyone: true })).toMatchObject({
      isError: true,
      text: copy.failed.forbidden,
    });
  });

  test("an operator sees everyone, the queue and the totals", async () => {
    const app = await connect("Marlow Dean", "operator");
    expect((await app.call("list_team", { everyone: true })).data.members).toHaveLength(13);
    expect((await app.call("list_queue")).data.tasks[0]).toMatchObject({ name: "Kit Arroyo" });
    expect((await app.call("get_org_stats")).data.seats).toMatchObject({ taken: 12, limit: 150 });
  });
});

describe("changing", () => {
  const ash = {
    email: "ash@example.org",
    name: "Ash Moss",
    seat: "premium",
    payer: "sponsor",
    purpose: "Writing docs",
  };

  test("asking changes nothing, and money is only confirmed on the website", async () => {
    const app = await connect("Robin Vale", "sponsor");
    const before = await counts();
    const asked = await app.call("add_member", ash);
    const id = await changeId();
    expect(asked.data.summary[0]).toBe(
      copy.apps.changes.add("Ash Moss", "ash@example.org", "Lighthouse", "Premium"),
    );
    expect(asked.data.summary[1]).toMatch(/^Robin Vale is billed \$\d+\.\d\d now, then \$40\.00/);
    expect(asked.data.next).toContain(`${BASE}/confirm/${id}`);
    expect(await counts()).toEqual(before);

    const tried = await app.call("confirm_change", { changeId: id });
    expect(tried).toMatchObject({
      isError: true,
      text: copy.apps.tools.notInChat(`${BASE}/confirm/${id}`),
    });
    expect(await counts()).toEqual(before);

    const confirmed = await web("Robin Vale", "sponsor").apps.confirm({ id });
    expect(confirmed.summary).toEqual(asked.data.summary);
    const logged = await db.select().from(auditLog).where(eq(auditLog.via, "mcp"));
    expect(logged).toMatchObject([{ action: "member.add", actorId: ids["Robin Vale"]! }]);
    // Once only.
    await expect(web("Robin Vale", "sponsor").apps.confirm({ id })).rejects.toThrow(
      copy.errors.changeGone,
    );
  });

  test("nobody else can confirm or decline it, and an old one is gone", async () => {
    const app = await connect("Robin Vale", "sponsor");
    await app.call("add_member", ash);
    const id = await changeId();
    for (const answer of ["confirm", "decline"] as const)
      await expect(web("Marlow Dean", "owner").apps[answer]({ id })).rejects.toThrow(
        copy.errors.changeGone,
      );
    await db.update(mcpChanges).set({ createdAt: new Date(Date.now() - 3_700_000) });
    await expect(web("Robin Vale", "sponsor").apps.confirm({ id })).rejects.toThrow(
      copy.errors.changeGone,
    );
  });

  test("a declined change cannot be confirmed", async () => {
    const app = await connect("Robin Vale", "sponsor");
    await app.call("add_member", ash);
    const id = await changeId();
    await web("Robin Vale", "sponsor").apps.decline({ id });
    await expect(web("Robin Vale", "sponsor").apps.confirm({ id })).rejects.toThrow(
      copy.errors.changeGone,
    );
  });

  test("a price that moved since the preview stops it", async () => {
    const app = await connect("Robin Vale", "sponsor");
    await app.call("add_member", ash);
    const before = await counts();
    await web("Marlow Dean", "owner").admin.setPrices({ standard: 900, premium: 4500 });
    await expect(
      web("Robin Vale", "sponsor").apps.confirm({ id: await changeId() }),
    ).rejects.toThrow(copy.errors.changeDifferent);
    // Only the new price was logged.
    expect(await counts()).toEqual(before.with(4, before[4]! + 1));
  });

  test("a role that was lost since the preview stops it", async () => {
    const app = await connect("Robin Vale", "sponsor");
    await app.call("add_member", ash);
    await expect(
      web("Robin Vale", "member").apps.confirm({ id: await changeId() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  test("a member cannot touch another team's seats", async () => {
    const app = await connect("Bex Tolland", "member");
    const memberId = (await seatOf("Juno Park")).id;
    for (const [name, args] of [
      ["request_seat_change", { memberId, seat: "premium" }],
      ["set_member_funding", { memberId, payer: "member" }],
    ] as const)
      expect(await app.call(name, args)).toMatchObject({
        isError: true,
        text: copy.failed.forbidden,
      });
    expect(await db.$count(mcpChanges)).toBe(0);
  });

  test("asking a sponsor for a seat can be confirmed in the chat, but only by the same app", async () => {
    const app = await connect("Idris Quill", "member");
    const seat = (await seatOf("Idris Quill")).seat === "premium" ? "standard" : "premium";
    const asked = await app.call("request_seat_change", { seat });
    const id = await changeId();
    expect(asked.data.next).toBe(copy.apps.tools.inChat(id));
    const other = await connect("Theo Lind", "member");
    expect(await other.call("confirm_change", { changeId: id })).toMatchObject({
      isError: true,
      text: copy.errors.changeGone,
    });
    expect((await app.call("confirm_change", { changeId: id })).data.done).toEqual(
      asked.data.summary,
    );
  });

  test("a sponsor's upgrade, move and new payer all wait for the website", async () => {
    const app = await connect("Robin Vale", "sponsor");
    const memberId = (await seatOf("Juno Park")).id;
    const { teams } = (await app.call("list_team")).data;
    const mapClub = teams.find((team: { name: string }) => team.name === "Map Club").teamId;
    const { sources } = (await app.call("list_my_bills")).data;
    const calls = [
      ["request_seat_change", { memberId, seat: "premium" }],
      ["move_member", { memberId, teamId: mapClub }],
      ["set_member_funding", { memberId, payer: "sponsor", sourceId: sources.at(-1).sourceId }],
    ] as const;
    const before = await counts();
    for (const [name, args] of calls) {
      const { data, isError } = await app.call(name, args);
      expect(isError).toBe(false);
      expect(data.summary.join()).toContain("Juno Park");
      expect(data.next).toContain("/confirm/");
    }
    expect(await counts()).toEqual(before);
    for (const { id } of await db.select().from(mcpChanges))
      await web("Robin Vale", "sponsor").apps.confirm({ id });
    expect(await db.$count(auditLog, eq(auditLog.via, "mcp"))).toBe(3);
  });

  test("a server request and a finished invite are confirmed in the chat", async () => {
    const app = await connect("Marlow Dean", "operator");
    await app.call("request_org_mcp", {
      name: "Maps",
      url: "https://maps.example.org/mcp",
      owner: "Sage",
      auth: "oauth",
      dataAccess: "Public maps",
    });
    await app.call("confirm_change", { changeId: await changeId() });
    expect(await db.$count(mcpRequests, eq(mcpRequests.name, "Maps"))).toBe(1);

    const { tasks } = (await app.call("list_queue")).data;
    await app.call("complete_task", { taskId: tasks[0].taskId });
    const [waiting] = await db
      .select()
      .from(mcpChanges)
      .where(eq(mcpChanges.kind, "complete_task"));
    expect(waiting!.confirmIn).toBe("chat");
    await app.call("confirm_change", { changeId: waiting!.id });
    expect((await seatOf("Kit Arroyo")).seat).toBe("premium");
  });

  test("marking a removal as done waits for the website", async () => {
    const app = await connect("Marlow Dean", "operator");
    const accountId = (await seatOf("Wren Abbey")).id;
    await web("Marlow Dean", "operator").members.end({ accountId, how: "remove" });
    const [task] = await db
      .select()
      .from(seatTasks)
      .where(and(eq(seatTasks.accountId, accountId), eq(seatTasks.status, "open")));
    const { data } = await app.call("complete_task", { taskId: task!.id });
    expect(data.next).toContain("/confirm/");
  });

  test("a refusal is explained, and nothing is saved", async () => {
    const app = await connect("Robin Vale", "sponsor");
    const memberId = (await seatOf("Juno Park")).id;
    const { seat } = await seatOf("Juno Park");
    expect(await app.call("request_seat_change", { memberId, seat })).toMatchObject({
      isError: true,
      text: copy.errors.sameSeat,
    });
    expect(await db.$count(mcpChanges)).toBe(0);
  });
});
