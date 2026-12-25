import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { PAGES } from "../src/lib/pages";
import { ACTIONS, decide, type Action, type Decision, type Target } from "../src/lib/permissions";
import {
  parseTemporaryRoles,
  resolveRole,
  roleFromGroups,
  ROLES,
  type Role,
} from "../src/lib/roles";
import { appRouter, createCaller } from "../src/server/api/root";
import {
  authorize,
  createCallerFactory,
  createTRPCRouter,
  procedureFor,
} from "../src/server/api/trpc";

const own = { own: true };
const sponsored = { sponsored: true };
// Action, target, then what a member, sponsor, operator and owner get. From docs/SCOPE.md.
const TABLE: [Action, Target, Decision, Decision, Decision, Decision][] = [
  ["viewSeat", own, "allow", "allow", "allow", "allow"],
  ["viewSeat", sponsored, "deny", "allow", "allow", "allow"],
  ["viewSeat", {}, "deny", "deny", "allow", "allow"],
  ["changeOwnSeat", own, "ask", "ask", "allow", "allow"],
  ["changeOwnSeat", { ...own, sponsored: true }, "ask", "allow", "allow", "allow"],
  ["changeOwnSeat", { ...own, selfPaying: true }, "allow", "allow", "allow", "allow"],
  ["changeOwnSeat", {}, "deny", "deny", "deny", "deny"],
  ["setOwnFunding", own, "deny", "allow", "allow", "allow"],
  ["setOwnFunding", { ...own, selfPaying: true }, "allow", "allow", "allow", "allow"],
  ["setOwnFunding", { selfPaying: true }, "deny", "deny", "deny", "deny"],
  ["manageMember", sponsored, "deny", "allow", "allow", "allow"],
  ["manageMember", {}, "deny", "deny", "allow", "allow"],
  ["choosePayer", sponsored, "deny", "allow", "allow", "allow"],
  ["choosePayer", {}, "deny", "deny", "allow", "allow"],
  ["moveMember", sponsored, "deny", "ask", "allow", "allow"],
  ["moveMember", {}, "deny", "deny", "allow", "allow"],
  ["requestOrgMcp", {}, "allow", "allow", "allow", "allow"],
  ["workQueue", {}, "deny", "deny", "allow", "allow"],
  ["importCsv", {}, "deny", "deny", "allow", "allow"],
  ["approveRefund", {}, "deny", "deny", "allow", "allow"],
  ["approveOrgMcp", {}, "deny", "deny", "deny", "allow"],
  ["changePolicy", {}, "deny", "deny", "deny", "allow"],
  ["assignOperators", {}, "deny", "deny", "deny", "allow"],
];

test.each(TABLE)(
  "%s on %j follows the scope",
  (action, target, member, sponsor, operator, owner) => {
    const expected = [member, sponsor, operator, owner];
    expect(ROLES.map((role) => decide(role, action, target))).toEqual(expected);
  },
);

test("every action is covered by the table above", () => {
  expect(new Set(TABLE.map(([action]) => action))).toEqual(new Set(ACTIONS));
});

test("the highest entitlement decides the role, and anything unexpected is a member", () => {
  expect(roleFromGroups(["claude-sponsor", "claude-owner"])).toBe("owner");
  expect(roleFromGroups(["claude-operator"])).toBe("operator");
  for (const g of [undefined, null, [], ["other", "claude-member"], "claude-owner"])
    expect(roleFromGroups(g)).toBe("member");
});

test("the temporary list only ever raises a role", () => {
  const list = parseTemporaryRoles("ident!a=sponsor, ident!b=owner,ident!a=member");
  expect(resolveRole("ident!a", [], list)).toBe("sponsor");
  expect(resolveRole("ident!a", ["claude-owner"], list)).toBe("owner");
  expect(resolveRole("ident!c", [], list)).toBe("member");
  expect(parseTemporaryRoles("").size).toBe(0);
});

test.each(["robin@example.org=owner", "ident!a", "ident!a=admin", "ident!a=owner=x"])(
  "a bad temporary list is refused: %s",
  (value) => expect(() => parseTemporaryRoles(value)).toThrow("TEMPORARY_ROLES"),
);

const viewer = (role: Role) => ({ id: role, personId: role, name: role, role });
const context = { db: null as never, today: "2027-01-08", via: "web" as const };

test("no API call works without signing in", async () => {
  const caller = createCaller({ ...context, viewer: null }) as unknown as Record<
    string,
    Record<string, () => Promise<unknown>>
  >;
  const paths = Object.keys(appRouter._def.procedures);
  expect(paths.length).toBeGreaterThan(0);
  for (const path of paths) {
    const [router = "", name = ""] = path.split(".");
    await expect(caller[router]![name]!()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  }
});

test("a role-only API call checks the role on the server", async () => {
  const router = createTRPCRouter({ work: procedureFor("workQueue").mutation(() => "done") });
  const as = (v: ReturnType<typeof viewer> | null) =>
    createCallerFactory(router)({ ...context, viewer: v });
  await expect(as(null).work()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(as(viewer("sponsor")).work()).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(await as(viewer("operator")).work()).toBe("done");
});

test("authorize refuses another team and passes on that someone must accept", () => {
  expect(() => authorize(viewer("sponsor"), "manageMember", { sponsored: false })).toThrow();
  expect(authorize(viewer("sponsor"), "moveMember", { sponsored: true })).toBe("ask");
});

test("every page checks access itself, for its own path", () => {
  const root = "src/app/(app)";
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) =>
    f.endsWith("page.tsx"),
  );
  expect(files).toHaveLength(Object.keys(PAGES).length);
  for (const file of files) {
    const path = `/${file.replace(/\/?page\.tsx$/, "")}`;
    expect(readFileSync(`${root}/${file}`, "utf8")).toContain(`await requirePage("${path}")`);
  }
});
