import { and, eq, ne } from "drizzle-orm";

import { atLeast } from "~/lib/roles";
import { authorize } from "~/server/api/trpc";
import { bills, fundingSources, memberships, outbox, teamMoves } from "~/server/db/schema";
import {
  audit,
  enqueue,
  inTransaction,
  lockAccount,
  findTeam,
  refuse,
  type ActionContext,
  type Scope,
} from "./core";
import { dropPlans } from "./plans";

type Found = Awaited<ReturnType<typeof lockAccount>>;

/** Unpaid bills follow the new payer, who counts as told today, so any charge waits two days. */
async function handOverBills(scope: Scope, accountId: string, payerId: string) {
  const { tx, today } = scope;
  // Someone else chose to pay ahead or by donation, so the new payer starts without either.
  await dropPlans(scope, accountId);
  const moved = await tx
    .update(bills)
    .set({ payerId, billedOn: today, hold: null, finalNoticeOn: null })
    .where(and(eq(bills.accountId, accountId), eq(bills.status, "open")))
    .returning();
  for (const bill of moved)
    await enqueue(tx, {
      channel: "slack",
      key: `bill:${bill.id}:${payerId}:${today}`,
      payload: { to: payerId, notice: "bill", code: bill.code, cents: bill.amountCents },
    });
}

export type SetPayer = {
  accountId: string;
  payer: "sponsor" | "member";
  /** An HCB source just for this member. It must belong to whoever pays. */
  sourceId?: string;
};

export function setPayer(ctx: ActionContext, input: SetPayer) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    const { account, membership, team, target } = await lockAccount(scope, input.accountId);
    if (!membership || !team) return refuse("noActiveSeat");
    const payerId = input.payer === "sponsor" ? team.sponsorId : account.personId;
    // People may pay for their own seat, but cannot hand that bill to their sponsor.
    const ownFunding = target.own && payerId === account.personId;
    authorize(viewer, ownFunding ? "setOwnFunding" : "choosePayer", target);
    if (input.sourceId) {
      const [source] = await tx
        .select()
        .from(fundingSources)
        .where(eq(fundingSources.id, input.sourceId));
      if (source?.personId !== payerId) return refuse("notTheirSource");
    }
    await changePayer(scope, membership, payerId, input.sourceId ?? null);
    return { payerId };
  });
}

/** Does not check who is asking, or whose source it is. */
export async function changePayer(
  scope: Scope,
  membership: NonNullable<Found["membership"]>,
  payerId: string,
  fundingOverrideId: string | null,
) {
  const { accountId } = membership;
  await scope.tx
    .update(memberships)
    .set({ payerId, fundingOverrideId })
    .where(eq(memberships.id, membership.id));
  if (payerId !== membership.payerId) await handOverBills(scope, accountId, payerId);
  await audit(scope, {
    action: "member.payer",
    target: accountId,
    before: { payerId: membership.payerId, sourceId: membership.fundingOverrideId },
    after: { payerId, sourceId: fundingOverrideId },
  });
}

async function finishMove(scope: Scope, { account, membership, team }: Found, toTeamId: string) {
  const { tx } = scope;
  if (!membership || !team) return refuse("noActiveSeat");
  const to = await findTeam(tx, toTeamId);
  // Someone who pays for themselves keeps doing so. Otherwise the new sponsor takes over.
  const payerId = membership.payerId === account.personId ? account.personId : to.sponsorId;
  const fundingOverrideId = payerId === membership.payerId ? membership.fundingOverrideId : null;
  await tx.update(memberships).set({ endsAt: new Date() }).where(eq(memberships.id, membership.id));
  await tx.insert(memberships).values({
    teamId: to.id,
    accountId: account.id,
    payerId,
    fundingOverrideId,
    purpose: membership.purpose,
  });
  if (payerId !== membership.payerId) await handOverBills(scope, account.id, payerId);
  await audit(scope, {
    action: "member.move",
    target: account.id,
    before: { teamId: team.id, payerId: membership.payerId },
    after: { teamId: to.id, payerId },
  });
}

/** Also calls off a move that waits for a sponsor. Does not check who is asking. */
export async function moveNow(scope: Scope, found: Found, toTeamId: string) {
  await scope.tx
    .update(teamMoves)
    .set({ status: "declined" })
    .where(and(eq(teamMoves.accountId, found.account.id), eq(teamMoves.status, "waiting")));
  await finishMove(scope, found, toTeamId);
}

/** Operators move people right away. Between sponsors, the other one has to accept. */
export function moveMember(ctx: ActionContext, input: { accountId: string; toTeamId: string }) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    const found = await lockAccount(scope, input.accountId);
    const { account, team, target } = found;
    if (!team) return refuse("noActiveSeat");
    const to = await findTeam(tx, input.toTeamId);
    const receiving = to.sponsorId === viewer.personId;
    const decision = authorize(viewer, "moveMember", { sponsored: target.sponsored || receiving });
    if (to.id === team.id) refuse("sameTeam");
    if (decision === "allow") {
      await moveNow(scope, found, to.id);
      return { status: "done" } as const;
    }
    const now = new Date();
    const [move] = await tx
      .insert(teamMoves)
      .values({
        accountId: account.id,
        fromTeamId: team.id,
        toTeamId: to.id,
        fromAcceptedAt: target.sponsored ? now : null,
        toAcceptedAt: receiving ? now : null,
        status: "waiting",
      })
      .onConflictDoNothing()
      .returning();
    if (!move) return refuse("alreadyAsked");
    await enqueue(tx, {
      channel: "slack",
      key: `move:${move.id}`,
      payload: {
        to: target.sponsored ? to.sponsorId : team.sponsorId,
        notice: "team_move",
        moveId: move.id,
      },
    });
    await audit(scope, { action: "move.ask", target: account.id, after: { toTeamId: to.id } });
    return { status: "asked" } as const;
  });
}

export function answerMove(ctx: ActionContext, input: { moveId: string; accept: boolean }) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    const [found] = await tx
      .select({ accountId: teamMoves.accountId })
      .from(teamMoves)
      .where(eq(teamMoves.id, input.moveId));
    if (!found) return refuse("noSuchRequest", "NOT_FOUND");
    const seat = await lockAccount(scope, found.accountId);
    const [move] = await tx
      .select()
      .from(teamMoves)
      .where(eq(teamMoves.id, input.moveId))
      .for("update");
    if (!move) return refuse("noSuchRequest", "NOT_FOUND");
    const from = await findTeam(tx, move.fromTeamId);
    const to = await findTeam(tx, move.toTeamId);
    const givesAway = from.sponsorId === viewer.personId;
    const receives = to.sponsorId === viewer.personId;
    authorize(viewer, "moveMember", { sponsored: givesAway || receives });
    if (move.status !== "waiting") refuse("alreadyAnswered");
    // Either sponsor may call it off, but whoever asked cannot also accept for the other side.
    const theirTurn =
      atLeast(viewer.role, "operator") ||
      (givesAway && !move.fromAcceptedAt) ||
      (receives && !move.toAcceptedAt);
    if (input.accept && !theirTurn) refuse("otherSponsorMustAccept");
    if (input.accept && seat.team?.id !== from.id) refuse("alreadyMoved");
    const now = new Date();
    await tx
      .update(teamMoves)
      .set(
        input.accept
          ? {
              status: "done",
              fromAcceptedAt: move.fromAcceptedAt ?? now,
              toAcceptedAt: move.toAcceptedAt ?? now,
            }
          : { status: "declined" },
      )
      .where(eq(teamMoves.id, move.id));
    if (input.accept) await finishMove(scope, seat, to.id);
    else await audit(scope, { action: "move.decline", target: move.accountId });
    return { status: input.accept ? "done" : "declined" } as const;
  });
}

/** At most one reminder a day for each seat, whoever presses the button. */
export function remind(ctx: ActionContext, input: { accountId: string }) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer, today } = scope;
    const { account, membership, target } = await lockAccount(scope, input.accountId);
    authorize(viewer, "manageMember", target);
    const open = await tx
      .select()
      .from(bills)
      .where(
        and(eq(bills.accountId, account.id), eq(bills.status, "open"), ne(bills.kind, "plan")),
      );
    if (!membership || open.length === 0) return refuse("nothingToPay");
    const key = `reminder:${account.id}:${today}`;
    if ((await tx.$count(outbox, eq(outbox.dedupeKey, key))) > 0) refuse("remindedToday");
    await enqueue(tx, {
      channel: "slack",
      key,
      payload: {
        to: membership.payerId,
        notice: "reminder",
        code: open.map((bill) => bill.code).join(", "),
        cents: open.reduce((sum, bill) => sum + bill.amountCents, 0),
      },
    });
    await audit(scope, { action: "member.remind", target: account.id });
    return { status: "reminded" } as const;
  });
}
