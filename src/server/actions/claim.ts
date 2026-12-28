// Connects a seat a sponsor added to the person it is for, once they sign in to Monet.
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";

import { authorize, type Viewer } from "~/server/api/trpc";
import type { Db } from "~/server/db";
import {
  bills,
  claudeAccounts,
  memberships,
  monthlyDonations,
  outbox,
  people,
  teamMoves,
  teams,
} from "~/server/db/schema";
import { audit, inTransaction, lockAccount, refuse, type ActionContext, type Tx } from "./core";

const LASTS = 14 * 24 * 60 * 60 * 1000;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Makes a link for the sponsor to pass on. Any earlier link for this seat stops working. */
export function makeSetupLink(ctx: ActionContext, input: { accountId: string }) {
  return inTransaction(ctx, async (scope) => {
    const { account, membership, target } = await lockAccount(scope, input.accountId);
    authorize(ctx.viewer, "manageMember", target);
    const [person] = await scope.tx.select().from(people).where(eq(people.id, account.personId));
    if (!membership) return refuse("noActiveSeat");
    if (person!.hcaId) return refuse("alreadyLinked");
    const token = randomBytes(24).toString("base64url");
    await scope.tx
      .update(claudeAccounts)
      .set({ setupTokenHash: hash(token), setupExpiresAt: new Date(Date.now() + LASTS) })
      .where(eq(claudeAccounts.id, account.id));
    await audit(scope, { action: "seat.link", target: account.id });
    return { path: `/join/${token}` };
  });
}

/** What a setup link is for, or null when it does not work, or is not for this person. */
export async function readSetupLink(db: Db | Tx, viewer: Viewer, token: string) {
  const [row] = await db
    .select({ account: claudeAccounts, name: people.name, hcaId: people.hcaId, team: teams })
    .from(claudeAccounts)
    .innerJoin(people, eq(people.id, claudeAccounts.personId))
    .innerJoin(
      memberships,
      and(eq(memberships.accountId, claudeAccounts.id), isNull(memberships.endsAt)),
    )
    .innerJoin(teams, eq(teams.id, memberships.teamId))
    .where(eq(claudeAccounts.setupTokenHash, hash(token)));
  if (!row || row.hcaId || row.account.setupExpiresAt! < new Date()) return null;
  // A sponsor who opens the link they made would take the seat by accident.
  if (row.team.sponsorId === viewer.personId) return { ownTeam: true as const, name: row.name };
  return {
    ownTeam: false as const,
    accountId: row.account.id,
    name: row.name,
    email: row.account.claudeEmail,
    team: row.team.name,
  };
}

/** An admin can import a team before its sponsor has signed in. */
async function takeOverTeam(tx: Tx, from: string, to: string) {
  const [theirs] = await tx.select().from(teams).where(eq(teams.sponsorId, from));
  if (!theirs) return;
  const [own] = await tx.select().from(teams).where(eq(teams.sponsorId, to));
  if (!own) {
    await tx.update(teams).set({ sponsorId: to }).where(eq(teams.id, theirs.id));
    return;
  }
  // They made a team of their own in the meantime. A sponsor has only one, so it takes everyone in.
  await tx
    .update(teamMoves)
    .set({ status: "declined" })
    .where(
      and(
        eq(teamMoves.status, "waiting"),
        or(eq(teamMoves.fromTeamId, theirs.id), eq(teamMoves.toTeamId, theirs.id)),
      ),
    );
  await tx
    .update(memberships)
    .set({ teamId: own.id })
    .where(and(eq(memberships.teamId, theirs.id), isNull(memberships.endsAt)));
}

export function claimSeat(ctx: ActionContext, input: { token: string }) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    const found = await readSetupLink(tx, viewer, input.token);
    if (!found || found.ownTeam) return refuse("badLink");
    const { account } = await lockAccount(scope, found.accountId);
    // Read again now that nobody else can use it.
    if (account.setupTokenHash !== hash(input.token)) refuse("badLink");
    const [from, to] = [account.personId, viewer.personId];
    await tx
      .update(claudeAccounts)
      .set({ personId: to, setupTokenHash: null, setupExpiresAt: null })
      .where(eq(claudeAccounts.id, account.id));
    // Until now a stand-in held their place. Whatever it sponsored or was to pay for is theirs.
    await takeOverTeam(tx, from, to);
    await tx.update(memberships).set({ payerId: to }).where(eq(memberships.payerId, from));
    await tx.update(bills).set({ payerId: to }).where(eq(bills.payerId, from));
    await tx
      .update(monthlyDonations)
      .set({ payerId: to })
      .where(eq(monthlyDonations.payerId, from));
    await tx
      .update(outbox)
      .set({ payload: sql`jsonb_set(${outbox.payload}, '{to}', to_jsonb(${to}::text))` })
      .where(sql`${outbox.payload}->>'to' = ${from}`);
    await audit(scope, {
      action: "seat.claim",
      target: account.id,
      before: { personId: from, name: found.name },
      after: { personId: to },
    });
    return { name: found.name };
  });
}
