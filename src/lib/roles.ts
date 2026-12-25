export type Role = "member" | "sponsor" | "operator" | "owner";

// Highest first. These are the claim names the Hack Club Auth directory must expose to Monet's app.
const ENTITLEMENTS = [
  ["claude-owner", "owner"],
  ["claude-operator", "operator"],
  ["claude-sponsor", "sponsor"],
] as const;

/** The highest role someone's Hack Club Auth entitlements give them. No entitlement means member. */
export function roleFromGroups(groups: unknown): Role {
  if (!Array.isArray(groups)) return "member";
  return ENTITLEMENTS.find(([claim]) => groups.includes(claim))?.[1] ?? "member";
}
