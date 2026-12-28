import { TRPCError } from "@trpc/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { cycleOn } from "~/lib/billing/calendar";
import type { Prices } from "~/lib/billing/prices";
import { copy } from "~/lib/copy";
import type { Target } from "~/lib/permissions";
import { SEAT_CENTS } from "~/lib/seats";
import type { Viewer } from "~/server/api/trpc";
import type { Db } from "~/server/db";
import {
  auditLog,
  claudeAccounts,
  cycles,
  memberships,
  outbox,
  settings,
  teams,
} from "~/server/db/schema";
import { isEmailed } from "~/server/email";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** `job` and `airtable` have nobody behind them that Monet knows. */
type Via = "web" | "mcp" | "job" | "airtable";
export type ActionContext = { db: Db; viewer: Viewer; today: string; via: Via };
export type Scope = Omit<ActionContext, "db"> & { tx: Tx };

/** Nobody. It has no permissions, and the audit log leaves out who it was. */
const JOB: Viewer = { id: "job", personId: "job", name: "job", role: "member" };
export const jobScope = (tx: Tx, today: string): Scope => ({ tx, today, viewer: JOB, via: "job" });

/** Every change runs in one transaction with its audit entry, so neither exists without the other. */
export const inTransaction = <T>(
  { db, ...rest }: ActionContext,
  work: (scope: Scope) => Promise<T>,
) => db.transaction((tx) => work({ tx, ...rest }));

type ErrorName = keyof typeof copy.errors;
export function refuse(name: ErrorName, code: "CONFLICT" | "NOT_FOUND" = "CONFLICT"): never {
  throw new TRPCError({ code, message: copy.errors[name] });
}

type Change = { action: string; target: string; before?: unknown; after?: unknown };
export async function audit({ tx, viewer, via }: Scope, change: Change) {
  await tx
    .insert(auditLog)
    .values({ ...change, actorId: viewer === JOB ? null : viewer.personId, via });
}

type Message = {
  channel: "slack" | "email" | "hcb" | "claude";
  key: string;
  payload: Record<string, unknown>;
};
/** The only way anything leaves Monet. Every row is a dry run until live sending is approved. */
export async function enqueue(tx: Tx, { channel, key, payload }: Message) {
  const rows = [{ channel, payload, dedupeKey: key, dryRun: true }];
  // Messages about money also go out by email.
  if (channel === "slack" && isEmailed(String(payload.notice)))
    rows.push({ channel: "email", payload, dedupeKey: `email:${key}`, dryRun: true });
  await tx.insert(outbox).values(rows).onConflictDoNothing({ target: outbox.dedupeKey });
}

/** Reads a seat with its team, and locks it so two changes cannot run at the same time. */
export async function lockAccount({ tx, viewer }: Scope, accountId: string) {
  const [account] = await tx
    .select()
    .from(claudeAccounts)
    .where(eq(claudeAccounts.id, accountId))
    .for("update");
  if (!account) return refuse("noSuchMember", "NOT_FOUND");
  const [current] = await tx
    .select({ membership: memberships, team: teams })
    .from(memberships)
    .innerJoin(teams, eq(teams.id, memberships.teamId))
    .where(and(eq(memberships.accountId, accountId), isNull(memberships.endsAt)));
  const target: Target = {
    own: account.personId === viewer.personId,
    selfPaying: current?.membership.payerId === account.personId,
    sponsored: current?.team.sponsorId === viewer.personId,
  };
  return { account, membership: current?.membership, team: current?.team, target };
}

export async function findTeam(tx: Tx, teamId: string) {
  const [team] = await tx.select().from(teams).where(eq(teams.id, teamId));
  return team ?? refuse("noSuchTeam", "NOT_FOUND");
}

/** The viewer's own team, made the first time they need one. */
export async function ownTeam({ tx, viewer }: Scope) {
  await tx
    .insert(teams)
    .values({ sponsorId: viewer.personId, name: copy.team.defaultName(viewer.name) })
    .onConflictDoNothing({ target: teams.sponsorId });
  const [team] = await tx.select().from(teams).where(eq(teams.sponsorId, viewer.personId));
  return team!;
}

export async function currentCycle(tx: Tx, today: string) {
  const cycle = cycleOn(today);
  await tx.insert(cycles).values(cycle).onConflictDoNothing({ target: cycles.renewsOn });
  const [row] = await tx.select().from(cycles).where(eq(cycles.renewsOn, cycle.renewsOn));
  return row!;
}

export const PRICES = "seat_cents";
export const pricesSchema = z
  .object({
    standard: z.int().positive(),
    premium: z.int().positive(),
  })
  .refine((p) => p.premium > p.standard);

export async function readPrices(tx: Tx | Db): Promise<Prices> {
  const [row] = await tx.select().from(settings).where(eq(settings.key, PRICES));
  return row ? pricesSchema.parse(row.value) : SEAT_CENTS;
}
