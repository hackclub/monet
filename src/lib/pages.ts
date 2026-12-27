import type { Role } from "./roles";

/** Every page, who may open it, and where it sits in the sidebar. */
export const PAGES = {
  "/": { name: "overview", minimum: "member", group: "team" },
  "/team": { name: "team", minimum: "sponsor", group: "team" },
  "/billing": { name: "billing", minimum: "member", group: "team" },
  "/mcp-servers": { name: "mcpServers", minimum: "member", group: "organization" },
  "/activity": { name: "activity", minimum: "member", group: "organization" },
  "/admin": { name: "adminOverview", minimum: "operator", group: "admin" },
  "/admin/queue": { name: "queue", minimum: "operator", group: "admin" },
  "/admin/members": { name: "members", minimum: "operator", group: "admin" },
  "/admin/mcp-requests": { name: "mcpRequests", minimum: "operator", group: "admin" },
} as const satisfies Record<string, { name: string; minimum: Role; group: string }>;

/** Only a setup link and a change to confirm are worth coming back to. Anything else could lead away. */
export const afterSignIn = (next: unknown) =>
  typeof next === "string" && /^\/(join|confirm)\/[\w-]+$/.test(next) ? next : "/";

export type PagePath = keyof typeof PAGES;
export type PageName = (typeof PAGES)[PagePath]["name"];
