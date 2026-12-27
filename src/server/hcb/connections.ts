// Each payer's own HCB login. Tokens are encrypted, never logged, and never leave this file unread.
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { and, eq, isNull } from "drizzle-orm";

import {
  audit,
  enqueue,
  inTransaction,
  jobScope,
  refuse,
  type ActionContext,
  type Tx,
} from "~/server/actions/core";
import type { Db } from "~/server/db";
import { fundingSources, hcbConnections } from "~/server/db/schema";
import { getHcb } from ".";
import { HcbSignedOutError, type Hcb, type Tokens } from "./client";

/** A token this close to its end could run out halfway through. */
const SPARE = 5 * 60 * 1000;

function key() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is missing");
  // Its own key, so nothing encrypted for sign-in can be used here, or the other way round.
  return `monet-hcb-tokens:${secret}`;
}
const seal = (data: string) => symmetricEncrypt({ key: key(), data });
const open = (data: string) => symmetricDecrypt({ key: key(), data });
const sealed = async (tokens: Tokens) => ({
  accessTokenEnc: await seal(tokens.access),
  refreshTokenEnc: await seal(tokens.refresh),
  expiresAt: tokens.expiresAt,
});

type Login = { personId: string; hcbUserId: string; onClearinghouse: boolean; tokens: Tokens };
export async function saveLogin(tx: Tx | Db, { personId, tokens, ...rest }: Login) {
  const row = { ...rest, ...(await sealed(tokens)), brokenAt: null };
  await tx
    .insert(hcbConnections)
    .values({ personId, ...row })
    .onConflictDoUpdate({ target: hcbConnections.personId, set: row });
}

/** Saves someone's login after HCB sends them back. */
export async function connect(
  ctx: ActionContext,
  input: { code: string; verifier: string },
  hcb: Hcb = getHcb(ctx.db),
) {
  const tokens = await hcb.exchangeCode(input);
  const [user, organizations] = await Promise.all([
    hcb.me(tokens.access),
    hcb.organizations(tokens.access),
  ]);
  await inTransaction(ctx, async (scope) => {
    const { personId } = ctx.viewer;
    const onClearinghouse = organizations.some((org) => org.id === hcb.clearinghouseId);
    await saveLogin(scope.tx, { personId, hcbUserId: user.id, onClearinghouse, tokens });
    await audit(scope, { action: "hcb.connect", target: personId });
  });
}

/** Their organizations stay listed, but nothing is charged until they connect again. */
export async function disconnect(ctx: ActionContext, hcb: Hcb = getHcb(ctx.db)) {
  const { personId } = ctx.viewer;
  const [row] = await inTransaction(ctx, async (scope) => {
    const gone = await scope.tx
      .delete(hcbConnections)
      .where(eq(hcbConnections.personId, personId))
      .returning();
    if (gone.length > 0) await audit(scope, { action: "hcb.disconnect", target: personId });
    return gone;
  });
  // Monet has already forgotten it, so HCB being down must not bring it back.
  if (row) await hcb.revoke(await open(row.accessTokenEnc)).catch(() => {});
}

/** HCB does not take this login any more. The person is told once. */
export const markSignedOut = (db: Db, personId: string, today: string) =>
  db.transaction(async (tx) => {
    const [row] = await tx
      .update(hcbConnections)
      .set({ brokenAt: new Date() })
      .where(and(eq(hcbConnections.personId, personId), isNull(hcbConnections.brokenAt)))
      .returning();
    if (!row) return;
    await enqueue(tx, {
      channel: "slack",
      key: `hcb-signed-out:${row.id}:${row.brokenAt!.getTime()}`,
      payload: { to: personId, notice: "hcb_signed_out" },
    });
    await audit(jobScope(tx, today), { action: "hcb.lost", target: personId });
  });

/** A token that works now, or null if this person has to connect again. */
export async function accessToken(db: Db, hcb: Hcb, personId: string, today: string) {
  try {
    return await db.transaction(async (tx) => {
      // HCB takes each refresh token once, so two requests must not use the same one.
      const [row] = await tx
        .select()
        .from(hcbConnections)
        .where(and(eq(hcbConnections.personId, personId), isNull(hcbConnections.brokenAt)))
        .for("update");
      if (!row) return null;
      if (row.expiresAt.getTime() - SPARE > Date.now()) return open(row.accessTokenEnc);
      const tokens = await hcb.refresh(await open(row.refreshTokenEnc));
      await tx
        .update(hcbConnections)
        .set(await sealed(tokens))
        .where(eq(hcbConnections.id, row.id));
      return tokens.access;
    });
  } catch (error) {
    if (!(error instanceof HcbSignedOutError)) throw error;
    await markSignedOut(db, personId, today);
    return null;
  }
}

/** Organizations the viewer could still add as a funding source. */
export async function organizationChoices(ctx: ActionContext, hcb: Hcb = getHcb(ctx.db)) {
  const { personId } = ctx.viewer;
  const token = await accessToken(ctx.db, hcb, personId, ctx.today);
  if (!token) return refuse("connectFirst");
  const [organizations, added] = await Promise.all([
    hcb.organizations(token),
    ctx.db.select().from(fundingSources).where(eq(fundingSources.personId, personId)),
  ]);
  const taken = new Set([hcb.clearinghouseId, ...added.map((source) => source.hcbOrgId)]);
  return organizations.filter((org) => org.canSend && !taken.has(org.id));
}

export async function addSource(
  ctx: ActionContext,
  input: { organizationId: string },
  hcb: Hcb = getHcb(ctx.db),
) {
  // Asked again here, so nobody can add an organization they are not on the team of.
  const choice = (await organizationChoices(ctx, hcb)).find((o) => o.id === input.organizationId);
  if (!choice) return refuse("notTheirSource");
  return inTransaction(ctx, async (scope) => {
    const { personId } = ctx.viewer;
    const mine = await scope.tx
      .select()
      .from(fundingSources)
      .where(eq(fundingSources.personId, personId))
      .for("update");
    const rank = [1, 2].find((wanted) => !mine.some((source) => source.rank === wanted)) ?? null;
    const [source] = await scope.tx
      .insert(fundingSources)
      .values({ personId, hcbOrgId: choice.id, label: choice.name, rank })
      .onConflictDoNothing()
      .returning();
    if (!source) return refuse("alreadyAnswered");
    await audit(scope, {
      action: "source.add",
      target: source.id,
      after: { label: choice.name, rank },
    });
    return { label: choice.name };
  });
}
