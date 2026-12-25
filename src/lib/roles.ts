/** Lowest first. */
export const ROLES = ["member", "sponsor", "operator", "owner"] as const;
export type Role = (typeof ROLES)[number];

export const atLeast = (role: Role, minimum: Role) => ROLES.indexOf(role) >= ROLES.indexOf(minimum);
const higher = (a: Role, b: Role) => (atLeast(a, b) ? a : b);

/**
 * The highest role someone's Hack Club Auth entitlements give them. The claim names are
 * claude-sponsor, claude-operator and claude-owner. No entitlement means member.
 */
export function roleFromGroups(groups: unknown): Role {
  if (!Array.isArray(groups)) return "member";
  return (
    ROLES.findLast((role) => role !== "member" && groups.includes(`claude-${role}`)) ?? "member"
  );
}

/**
 * Reads TEMPORARY_ROLES, a stand-in until the entitlements exist. The format is
 * "ident!abc=sponsor,ident!def=owner", using Hack Club Auth IDs and never emails.
 */
export function parseTemporaryRoles(value = ""): Map<string, Role> {
  const roles = new Map<string, Role>();
  for (const entry of value.split(/[\s,]+/).filter(Boolean)) {
    const [, id, name] = /^(ident![A-Za-z0-9]+)=(\w+)$/.exec(entry) ?? [];
    const role = ROLES.find((r) => r === name);
    if (!id || !role) throw new Error("TEMPORARY_ROLES must look like ident!abc=sponsor");
    roles.set(id, higher(role, roles.get(id) ?? "member"));
  }
  return roles;
}

/** Whichever is higher: the entitlements, or the temporary list. */
export const resolveRole = (id: string, groups: unknown, temporary: Map<string, Role>) =>
  higher(roleFromGroups(groups), temporary.get(id) ?? "member");
