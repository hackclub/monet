// Connects someone to the Claude seat they already have. Their Claude email is often not the one they
// use for Hack Club Auth, and typing an email proves nothing, so a person checks that it is theirs.
import { and, desc, eq, gt, inArray, isNull, ne } from "drizzle-orm";

import { atLeast } from "~/lib/roles";
import { authorize, type Viewer } from "~/server/api/trpc";
import {
  claudeAccounts,
  claudeMembers,
  linkRequests,
  memberships,
  people,
  teams,
} from "~/server/db/schema";
import { takeSeat } from "./claim";
import {
  audit,
  enqueue,
  findTeam,
  inTransaction,
  lockAccount,
  ownTeam,
  refuse,
  type ActionContext,
  type Scope,
} from "./core";
import { adopt, isUnknown, lockSeats } from "./seats";

const DAY = 24 * 60 * 60 * 1000;
/** Each request can message a sponsor, so nobody gets to try a whole list of emails. */
const PER_DAY = 5;

/**
 * Connects a seat when someone signs in with the email it is on. Only pass an email that Hack Club
 * Auth vouches for.
 */
export function linkByEmail(ctx: ActionContext, email: string) {
  return inTransaction(ctx, async (scope) => {
    const [waiting] = await scope.tx
      .select({ id: claudeAccounts.id })
      .from(claudeAccounts)
      .innerJoin(people, eq(people.id, claudeAccounts.personId))
      .where(eq(claudeAccounts.claudeEmail, email.trim().toLowerCase()));
    if (!waiting) return false;
    const { account, membership } = await lockAccount(scope, waiting.id);
    const [holder] = await scope.tx.select().from(people).where(eq(people.id, account.personId));
    if (!membership || holder!.hcaId) return false;
    const change = await takeSeat(scope, account, ctx.viewer.personId);
    await audit(scope, { action: "seat.match", target: account.id, ...change });
    return true;
  });
}

/** Whoever can say if this email is theirs: the sponsor of that seat, or else every admin. */
async function askReviewers({ tx, viewer }: Scope, requestId: string, email: string) {
  const [seat] = await tx
    .select({ sponsorId: teams.sponsorId, hcaId: people.hcaId })
    .from(claudeAccounts)
    .innerJoin(people, eq(people.id, claudeAccounts.personId))
    .innerJoin(
      memberships,
      and(eq(memberships.accountId, claudeAccounts.id), isNull(memberships.endsAt)),
    )
    .innerJoin(teams, eq(teams.id, memberships.teamId))
    .where(eq(claudeAccounts.claudeEmail, email));
  const send = (payload: { to: string; notice: string }) =>
    enqueue(tx, {
      channel: "slack",
      key: `link-request:${requestId}:${payload.to}`,
      payload: { ...payload, requestId },
    });
  if (seat && !seat.hcaId && seat.sponsorId !== viewer.personId)
    return send({ to: seat.sponsorId, notice: "link_request" });
  const admins = await tx
    .select({ id: people.id })
    .from(people)
    .where(and(inArray(people.role, ["operator", "owner"]), ne(people.id, viewer.personId)));
  for (const { id } of admins) await send({ to: id, notice: "link_request_admin" });
}

/**
 * Answers the same whether or not anyone has a seat with this email. Otherwise anyone with a Hack
 * Club account could find out who does.
 */
export function requestLink(ctx: ActionContext, input: { email: string }) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    const claudeEmail = input.email.trim().toLowerCase();
    // One at a time for each person, so the limit and the one waiting request both hold.
    await tx.select().from(people).where(eq(people.id, viewer.personId)).for("update");
    const recent = await tx
      .select()
      .from(linkRequests)
      .where(
        and(
          eq(linkRequests.personId, viewer.personId),
          gt(linkRequests.createdAt, new Date(Date.now() - DAY)),
        ),
      )
      .orderBy(desc(linkRequests.createdAt));
    if (recent.some((row) => row.status === "waiting" && row.claudeEmail === claudeEmail))
      refuse("alreadyAsked");
    if (recent.length >= PER_DAY) refuse("tooManyLinks");
    // A new row, not a changed one: whoever accepts must get the email they were looking at.
    await tx
      .update(linkRequests)
      .set({ status: "canceled" })
      .where(and(eq(linkRequests.personId, viewer.personId), eq(linkRequests.status, "waiting")));
    const [request] = await tx
      .insert(linkRequests)
      .values({ personId: viewer.personId, claudeEmail })
      .returning();
    await askReviewers(scope, request!.id, claudeEmail);
    // The request and not the seat, or their own activity page would name whose seat it is.
    await audit(scope, { action: "link.ask", target: request!.id, after: { claudeEmail } });
    return { status: "asked" } as const;
  });
}

type Answer = {
  requestId: string;
  accept: boolean;
  /** For a seat that is on no team yet. "own" is the team of the person who asked. */
  teamId?: string;
  payer?: "sponsor" | "member";
};

export function answerLink(ctx: ActionContext, input: Answer) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    const byId = eq(linkRequests.id, input.requestId);
    const [asked] = await tx.select().from(linkRequests).where(byId);
    if (!asked) return refuse("noSuchRequest", "NOT_FOUND");
    if (asked.status !== "waiting") return refuse("alreadyAnswered");
    // In the order every other change uses: all seats, then one seat, then what belongs to it.
    if (input.teamId) await lockSeats(tx);
    const [known] = await tx
      .select({ id: claudeAccounts.id })
      .from(claudeAccounts)
      .where(eq(claudeAccounts.claudeEmail, asked.claudeEmail));
    const found = known && (await lockAccount(scope, known.id));
    const [holder] = found
      ? await tx.select().from(people).where(eq(people.id, found.account.personId))
      : [];
    // A sponsor answers only for a seat they added that nobody has connected yet.
    if (found && !holder!.hcaId) authorize(viewer, "manageMember", found.target);
    else authorize(viewer, "workQueue");
    if (asked.personId === viewer.personId) refuse("ownLink");
    // Read again now that nobody else can answer it.
    const [request] = await tx.select().from(linkRequests).where(byId).for("update");
    if (request!.status !== "waiting") refuse("alreadyAnswered");

    const status = input.accept ? "accepted" : "declined";
    await tx.update(linkRequests).set({ status, reviewerId: viewer.personId }).where(byId);
    const target = input.accept
      ? await connect(scope, asked, found, input)
      : { target: asked.id, after: { claudeEmail: asked.claudeEmail } };
    await audit(scope, { action: `link.${status}`, ...target });
    await enqueue(tx, {
      channel: "slack",
      key: `link-answer:${asked.id}`,
      payload: { to: asked.personId, notice: `link_${status}` },
    });
    return { status } as const;
  });
}

async function connect(
  scope: Scope,
  { personId, claudeEmail }: typeof linkRequests.$inferSelect,
  found: Awaited<ReturnType<typeof lockAccount>> | undefined,
  input: Answer,
) {
  const { tx, viewer } = scope;
  if (found) {
    if (!found.membership) return refuse("noActiveSeat");
    return { target: found.account.id, ...(await takeSeat(scope, found.account, personId)) };
  }
  const [listed] = await tx
    .select()
    .from(claudeMembers)
    .where(and(eq(claudeMembers.email, claudeEmail), isUnknown(tx)));
  if (!listed) return refuse("noSeatWithEmail");
  if (!input.teamId) return refuse("pickTeam");
  const [person] = await tx.select().from(people).where(eq(people.id, personId));
  let team;
  if (input.teamId === "own") {
    if (!atLeast(person!.role, "sponsor")) return refuse("noSuchTeam", "NOT_FOUND");
    const asThem: Viewer = { ...viewer, personId, name: person!.name };
    team = await ownTeam({ ...scope, viewer: asThem });
  } else team = await findTeam(tx, input.teamId);
  const account = await adopt(scope, listed, { team, payer: input.payer ?? "sponsor", personId });
  return { target: account.id, after: { personId, teamId: team.id } };
}
