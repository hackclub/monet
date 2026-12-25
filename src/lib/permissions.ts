// The "Features and permissions" table in docs/SCOPE.md. Every server action asks this file.
import { atLeast, type Role } from "./roles";

/** "ask" means the request may be made, but someone else has to accept it first. */
export type Decision = "allow" | "ask" | "deny";

/** Facts about what is being acted on. The server looks these up. Anything left out counts as no. */
export type Target = {
  /** It is the viewer's own seat. */
  own?: boolean;
  /** The member pays for this seat themselves. */
  selfPaying?: boolean;
  /** The viewer sponsors the team this member is in, or is moving to. */
  sponsored?: boolean;
};

type Rule = (role: Role, target: Target) => Decision;
const when = (ok: boolean | undefined): Decision => (ok ? "allow" : "deny");
const from =
  (minimum: Role): Rule =>
  (role) =>
    when(atLeast(role, minimum));
const sponsorOfTeam: Rule = (role, t) =>
  when(atLeast(role, "operator") || (role === "sponsor" && t.sponsored));

const RULES = {
  viewSeat: (role, t) => when(t.own || sponsorOfTeam(role, t) === "allow"),
  changeOwnSeat: (role, t) => {
    if (!t.own) return "deny";
    // Being a sponsor is not enough: on someone else's team, that person pays, so they are asked.
    const paysForIt = t.selfPaying || (role === "sponsor" && t.sponsored);
    return paysForIt || atLeast(role, "operator") ? "allow" : "ask";
  },
  setOwnFunding: (role, t) => when(t.own && (t.selfPaying || atLeast(role, "sponsor"))),
  /** Add, suspend, remove or change someone's seat. */
  manageMember: sponsorOfTeam,
  choosePayer: sponsorOfTeam,
  /** Both sponsors must accept, unless an operator does it. */
  moveMember: (role, t) => {
    if (atLeast(role, "operator")) return "allow";
    return role === "sponsor" && t.sponsored ? "ask" : "deny";
  },
  requestOrgMcp: from("member"),
  workQueue: from("operator"),
  importCsv: from("operator"),
  /** Refunds send money out, so a person always approves them. */
  approveRefund: from("operator"),
  approveOrgMcp: from("owner"),
  changePolicy: from("owner"),
  assignOperators: from("owner"),
} satisfies Record<string, Rule>;

export type Action = keyof typeof RULES;
export const ACTIONS = Object.keys(RULES) as Action[];

export const decide = (role: Role, action: Action, target: Target = {}): Decision =>
  RULES[action](role, target);
