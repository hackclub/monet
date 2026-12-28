// Puts many people on teams at once, from a file an admin filled in.
import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { copy } from "~/lib/copy";
import { parseTeams, writeTeams } from "~/lib/teams-file";
import { authorize } from "~/server/api/trpc";
import {
  claudeAccounts,
  claudeMembers,
  memberships,
  people,
  teams,
  user,
} from "~/server/db/schema";
import { audit, inTransaction, lockAccount, type ActionContext, type Scope, type Tx } from "./core";
import { adopt, isUnknown, lockSeats, savePurpose } from "./seats";
import { changePayer, moveNow } from "./teams";

const accountWith = async (tx: Tx, email: string) =>
  (await tx.select().from(claudeAccounts).where(eq(claudeAccounts.claudeEmail, email)))[0];

const listedWith = async (tx: Tx, email: string) =>
  (
    await tx
      .select()
      .from(claudeMembers)
      .where(and(eq(claudeMembers.email, email), isUnknown(tx)))
  )[0];

/**
 * The sponsor's own Claude email comes first. A sponsor without a seat is found by the email they
 * sign in to Monet with. An admin names them here, so this gives nobody a role or a login.
 */
async function findSponsor(tx: Tx, email: string) {
  const account = await accountWith(tx, email);
  const [signedIn] = account
    ? []
    : await tx
        .select({ personId: user.personId })
        .from(user)
        .where(and(eq(user.email, email), eq(user.emailVerified, true)));
  const personId = account?.personId ?? signedIn?.personId;
  if (personId) return personId;
  // They have a seat in Claude that is not in Monet yet. Their own row, or a later file, adds it.
  const listed = await listedWith(tx, email);
  if (!listed) return null;
  const [made] = await tx
    .insert(people)
    .values({ name: listed.name || listed.email })
    .returning();
  return made!.id;
}

async function importRows(scope: Scope, csv: string) {
  const { tx } = scope;
  const { rows, error } = parseTeams(csv);
  if (error !== undefined) throw new TRPCError({ code: "CONFLICT", message: error });
  const done = {
    added: 0,
    changed: 0,
    same: 0,
    teams: 0,
    /** Nobody has said who sponsors them. */
    blank: rows.filter((row) => !row.sponsor).length,
    noSeat: [] as string[],
    noSponsor: [] as string[],
  };

  const justAdded = new Set<string>();
  const toTeams = new Map<string, typeof teams.$inferSelect | null>();
  for (const { sponsor } of rows) {
    if (!sponsor || toTeams.has(sponsor)) continue;
    const personId = await findSponsor(tx, sponsor);
    if (!personId) {
      toTeams.set(sponsor, null);
      continue;
    }
    const [person] = await tx.select().from(people).where(eq(people.id, personId));
    const named = rows.find((row) => row.sponsor === sponsor && row.team);
    const [made] = await tx
      .insert(teams)
      .values({ sponsorId: personId, name: named?.team ?? copy.team.defaultName(person!.name) })
      .onConflictDoNothing({ target: teams.sponsorId })
      .returning();
    if (made) done.teams++;
    const [team] = await tx.select().from(teams).where(eq(teams.sponsorId, personId));
    toTeams.set(sponsor, team!);
    // Their seat comes along even without a row of its own. Otherwise a later file would not know
    // that whoever sponsors this team is the person with that seat.
    const own = await listedWith(tx, sponsor);
    if (own && !(await accountWith(tx, sponsor))) {
      await adopt(scope, own, { team: team!, payer: "sponsor", personId });
      done.added++;
      justAdded.add(sponsor);
    }
  }

  // Seats are locked in the same order everywhere, so two changes cannot block each other.
  const accounts = await tx
    .select()
    .from(claudeAccounts)
    .where(
      inArray(
        claudeAccounts.claudeEmail,
        rows.map((row) => row.email),
      ),
    )
    .orderBy(asc(claudeAccounts.id))
    .for("update");
  const known = new Map(accounts.map((account) => [account.claudeEmail, account.id]));
  for (const { email, sponsor, payer, purpose } of rows) {
    if (!sponsor) continue;
    const team = toTeams.get(sponsor);
    if (!team) {
      done.noSponsor.push(email);
      continue;
    }
    const accountId = known.get(email);
    if (!accountId) {
      const listed = await listedWith(tx, email);
      if (!listed) done.noSeat.push(email);
      else {
        await adopt(scope, listed, { team, payer, purpose: purpose || null });
        done.added++;
      }
      continue;
    }
    let found = await lockAccount(scope, accountId);
    if (!found.membership) {
      done.noSeat.push(email);
      continue;
    }
    let changed = false;
    if (found.membership.teamId !== team.id) {
      await moveNow(scope, found, team.id);
      found = await lockAccount(scope, accountId);
      changed = true;
    }
    const payerId = payer === "sponsor" ? team.sponsorId : found.account.personId;
    if (found.membership!.payerId !== payerId) {
      await changePayer(scope, found.membership!, payerId, null);
      changed = true;
    }
    const isSponsor = found.account.personId === team.sponsorId;
    if (!isSponsor && purpose && purpose !== found.membership!.purpose) {
      await savePurpose(scope, found, purpose);
      changed = true;
    }
    if (changed) done.changed++;
    else if (!justAdded.has(email)) done.same++;
  }
  return done;
}

export function importTeams(ctx: ActionContext, input: { csv: string }) {
  return inTransaction(ctx, async (scope) => {
    authorize(ctx.viewer, "importCsv");
    await lockSeats(scope.tx);
    const done = await importRows(scope, input.csv);
    const { added, changed, teams: made } = done;
    await audit(scope, {
      action: "teams.import",
      target: ctx.viewer.personId,
      after: { added, changed, teams: made },
    });
    return done;
  });
}

class Undo extends Error {}
/** What importing this file would do. It does all of it, then takes it back. */
export async function checkTeams(ctx: ActionContext, input: { csv: string }) {
  let done: Awaited<ReturnType<typeof importTeams>> | undefined;
  try {
    await ctx.db.transaction(async (tx) => {
      // A transaction inside this one, so the import runs exactly as it would.
      done = await importTeams({ ...ctx, db: tx as unknown as ActionContext["db"] }, input);
      throw new Undo();
    });
  } catch (error) {
    if (!(error instanceof Undo)) throw error;
  }
  return done!;
}

/** Everyone with a seat, as a file to fill in. What Monet knows already is filled in. */
export async function teamsFile(ctx: ActionContext) {
  authorize(ctx.viewer, "importCsv");
  const { db } = ctx;
  const sponsors = alias(claudeAccounts, "sponsors");
  const [current, unknown, logins] = await Promise.all([
    db
      .select({
        name: people.name,
        email: claudeAccounts.claudeEmail,
        personId: claudeAccounts.personId,
        payerId: memberships.payerId,
        purpose: memberships.purpose,
        team: teams.name,
        sponsorId: teams.sponsorId,
        sponsorEmail: sponsors.claudeEmail,
      })
      .from(memberships)
      .innerJoin(claudeAccounts, eq(claudeAccounts.id, memberships.accountId))
      .innerJoin(people, eq(people.id, claudeAccounts.personId))
      .innerJoin(teams, eq(teams.id, memberships.teamId))
      .leftJoin(sponsors, eq(sponsors.personId, teams.sponsorId))
      .where(isNull(memberships.endsAt))
      .orderBy(asc(teams.name), asc(people.name)),
    db.select().from(claudeMembers).where(isUnknown(db)).orderBy(asc(claudeMembers.name)),
    db.select({ personId: user.personId, email: user.email }).from(user),
  ]);
  const loginOf = new Map(logins.map((login) => [login.personId, login.email]));
  // Someone can have more than one Claude account, and the join lists each. The first one is enough.
  const once = new Map(current.toReversed().map((row) => [row.email, row]));
  const rows = [...once.values()].toReversed().map((row) => ({
    name: row.name,
    email: row.email,
    sponsor: row.sponsorEmail ?? loginOf.get(row.sponsorId)?.toLowerCase() ?? "",
    payer: row.payerId === row.sponsorId ? ("sponsor" as const) : ("member" as const),
    team: row.team,
    purpose: row.purpose ?? "",
  }));
  const blank = { sponsor: "", payer: "member" as const, team: "", purpose: "" };
  const more = unknown.map(({ name, email }) => ({ name, email, ...blank }));
  return { csv: writeTeams([...rows, ...more]) };
}
