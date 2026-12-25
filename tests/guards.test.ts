import { expect, mock, test } from "bun:test";

import { roleFromGroups } from "../src/lib/roles";
import { isolationProblems } from "../src/server/isolation";
import { createGuardedFetch } from "../src/server/outbound";

test("a safe environment has no problems", () => {
  const env = { DRY_RUN: "true", LIVE_HCB: "false", LIVE_SLACK: "", HACKCLUB_CLIENT_SECRET: "x" };
  expect(isolationProblems(env)).toEqual([]);
});

test.each([
  [{ DRY_RUN: "false" }],
  [{ DRY_RUN: "0" }],
  [{ LIVE_HCB: "true" }],
  [{ LIVE_SEATS: "1" }],
  [{ LIVE_SEAT: "false" }],
  [{ HCB_CLIENT_SECRET: "x" }],
  [{ SLACK_BOT_TOKEN: "x" }],
  [{ ANTHROPIC_API_KEY: "x" }],
  [{ CLAUDE_CODE_OAUTH_TOKEN: "x" }],
  [{ NOTES: "xoxb-1-2" }],
  [{ NOTES: "sk-ant-abc" }],
])("the app refuses to start with %j", (env) => {
  expect(isolationProblems(env)).toHaveLength(1);
});

test("problems never repeat a credential's value", () => {
  expect(isolationProblems({ SLACK_BOT_TOKEN: "xoxb-hidden" }).join()).not.toContain("hidden");
});

const setup = () => {
  const real = mock(async () => new Response("ok"));
  return { real, guarded: createGuardedFetch(real as unknown as typeof fetch) };
};

test.each([
  "https://hcb.hackclub.com/api/v4/user",
  "https://slack.com/api/chat.postMessage",
  "https://api.anthropic.com/v1/organizations/me",
  "https://claude.ai/",
  "https://example.com/",
  "https://auth.hackclub.com.example.com/",
  "https://auth.hackclub.com@example.com/",
  "http://auth.hackclub.com/",
  "https://auth.hackclub.com:8443/",
  "file:///etc/passwd",
])("requests to %s are blocked", async (url) => {
  const { real, guarded } = setup();
  await expect(guarded(url)).rejects.toThrow("Blocked a request");
  if (!url.startsWith("file:"))
    await expect(guarded(new Request(url))).rejects.toThrow("Blocked a request");
  expect(real).not.toHaveBeenCalled();
});

test("localhost and Hack Club Auth are allowed, and redirects are not followed", async () => {
  const { real, guarded } = setup();
  for (const url of ["http://localhost:3000/", "http://127.0.0.1/", "https://auth.hackclub.com/x"])
    await guarded(url);
  expect(real).toHaveBeenCalledTimes(3);
  for (const call of real.mock.calls as unknown as [string, RequestInit][])
    expect(call[1].redirect).toBe("error");
});

test("the highest entitlement decides the role, and anything unexpected is a member", () => {
  expect(roleFromGroups(["claude-sponsor", "claude-owner"])).toBe("owner");
  expect(roleFromGroups(["claude-operator"])).toBe("operator");
  expect(roleFromGroups(["claude-sponsor"])).toBe("sponsor");
  for (const g of [undefined, null, [], ["other"], "claude-owner"])
    expect(roleFromGroups(g)).toBe("member");
});
