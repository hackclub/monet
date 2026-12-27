// A stand-in for HCB that lives in Monet's own database. It follows HCB's rules as its code has
// them, but the people, organizations and money are made up. It makes no web requests.
import { and, desc, eq, gte, sql } from "drizzle-orm";

import { createHash, createHmac } from "node:crypto";

import type { Tx } from "~/server/actions/core";
import type { Db } from "~/server/db";
import {
  HcbRefusedError,
  HcbSignedOutError,
  type Hcb,
  type Organization,
  type Tokens,
  type Transfer,
} from "./client";
import {
  pretendDonations,
  pretendMembers,
  pretendOrganizations,
  pretendTransfers,
} from "./pretend-tables";

export const PRETEND_CLEARINGHOUSE = "pretend-clearinghouse";
/** The same as HCB's. */
const TOKEN_LASTS = 2 * 60 * 60 * 1000;
const STARTING_CENTS = 500_00;

export const tokensFor = (userId: string): Tokens => {
  const expiresAt = new Date(Date.now() + TOKEN_LASTS);
  return {
    access: `pretend.${expiresAt.getTime()}.${userId}`,
    refresh: `pretend-refresh.${userId}`,
    expiresAt,
  };
};
/** Signed, so nobody can make a code for someone else. The pretend authorize page hands these out. */
export function pretendCode(userId: string, challenge: string) {
  const signed = createHmac("sha256", process.env.BETTER_AUTH_SECRET ?? "")
    .update(`pretend-hcb ${userId} ${challenge}`)
    .digest("base64url");
  return `pretend-code.${userId}.${signed}`;
}
const after = (prefix: string, value: string) => {
  if (!value.startsWith(prefix)) throw new HcbSignedOutError("invalid_grant");
  return value.slice(prefix.length);
};
const userOf = (accessToken: string) => {
  const [expires, ...userId] = after("pretend.", accessToken).split(".");
  if (Number(expires) <= Date.now()) throw new HcbSignedOutError("invalid_auth");
  return userId.join(".");
};

/** Gives someone two organizations to pick from, and admins the clearinghouse too. */
export async function setUpPretendUser(
  db: Db | Tx,
  { personId, name, admin }: { personId: string; name: string; admin: boolean },
) {
  await ensureClearinghouse(db);
  if ((await db.$count(pretendMembers, eq(pretendMembers.userId, personId))) === 0) {
    const first = name.split(" ")[0]!;
    const made = await db
      .insert(pretendOrganizations)
      .values(
        [`${first}'s program`, `${first}'s events`].map((label) => ({
          name: label,
          balanceCents: STARTING_CENTS,
        })),
      )
      .returning();
    await db
      .insert(pretendMembers)
      .values(made.map((org) => ({ organizationId: org.id, userId: personId })));
  }
  if (admin)
    await db
      .insert(pretendMembers)
      .values({ organizationId: PRETEND_CLEARINGHOUSE, userId: personId })
      .onConflictDoNothing();
}

export const ensureClearinghouse = (db: Db | Tx) =>
  db
    .insert(pretendOrganizations)
    .values({
      id: PRETEND_CLEARINGHOUSE,
      name: "Pretend clearinghouse",
      balanceCents: STARTING_CENTS,
    })
    .onConflictDoNothing();

export class PretendHcb implements Hcb {
  clearinghouseId = PRETEND_CLEARINGHOUSE;
  donationPage: string;

  constructor(
    private db: Db,
    origin: string,
  ) {
    this.donationPage = `${origin}/pretend-hcb/donate`;
  }

  authorizeUrl({ state, challenge }: { state: string; challenge: string }) {
    return `/pretend-hcb/authorize?${new URLSearchParams({ state, code_challenge: challenge })}`;
  }
  async exchangeCode({ code, verifier }: { code: string; verifier: string }) {
    const userId = after("pretend-code.", code).split(".")[0]!;
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    if (code !== pretendCode(userId, challenge)) throw new HcbRefusedError("invalid_grant");
    return tokensFor(userId);
  }
  async refresh(refreshToken: string) {
    return tokensFor(after("pretend-refresh.", refreshToken));
  }
  async revoke() {}

  async me(accessToken: string) {
    return { id: userOf(accessToken), name: "Pretend HCB user" };
  }

  async organizations(accessToken: string): Promise<Organization[]> {
    const rows = await this.db
      .select({ id: pretendOrganizations.id, name: pretendOrganizations.name })
      .from(pretendOrganizations)
      .innerJoin(pretendMembers, eq(pretendMembers.organizationId, pretendOrganizations.id))
      .where(eq(pretendMembers.userId, userOf(accessToken)))
      .orderBy(pretendOrganizations.name);
    return rows.map((row) => ({ ...row, canSend: true }));
  }

  private async checkMember(accessToken: string, organizationId: string) {
    const userId = userOf(accessToken);
    const isMember = and(
      eq(pretendMembers.organizationId, organizationId),
      eq(pretendMembers.userId, userId),
    );
    if ((await this.db.$count(pretendMembers, isMember)) === 0)
      throw new HcbRefusedError("not_authorized");
    return userId;
  }

  async createTransfer(
    accessToken: string,
    input: { fromId: string; toId: string; cents: number; name: string },
  ) {
    const requestedBy = await this.checkMember(accessToken, input.fromId);
    if (input.cents <= 0) throw new HcbRefusedError("amount_cents must be greater than 0");
    await ensureClearinghouse(this.db);
    return this.db.transaction(async (tx) => {
      const [from] = await tx
        .update(pretendOrganizations)
        .set({ balanceCents: sql`${pretendOrganizations.balanceCents} - ${input.cents}` })
        .where(
          and(
            eq(pretendOrganizations.id, input.fromId),
            gte(pretendOrganizations.balanceCents, input.cents),
          ),
        )
        .returning();
      if (!from)
        throw new HcbRefusedError("You don't have enough money to make this disbursement.");
      const [row] = await tx
        .insert(pretendTransfers)
        .values({ ...input, status: "pending", requestedBy })
        .returning();
      return asTransfer(row!);
    });
  }

  async findTransfers(accessToken: string, fromId: string, text: string) {
    await this.checkMember(accessToken, fromId);
    const rows = await this.db
      .select()
      .from(pretendTransfers)
      .where(
        and(
          eq(pretendTransfers.fromId, fromId),
          sql`position(${text} in ${pretendTransfers.name}) > 0`,
        ),
      );
    return rows.map(asTransfer);
  }

  /** Pretend HCB staff approve a transfer the first time anyone asks how it is going. */
  async readTransfer(accessToken: string, fromId: string, transactionId: string) {
    await this.checkMember(accessToken, fromId);
    return this.db.transaction(async (tx) => {
      const byId = and(
        eq(pretendTransfers.id, transactionId.replace("txn_", "")),
        eq(pretendTransfers.fromId, fromId),
      );
      const [row] = await tx.select().from(pretendTransfers).where(byId).for("update");
      if (!row) throw new HcbRefusedError("resource_not_found");
      if (row.status !== "pending") return asTransfer(row);
      await tx
        .update(pretendOrganizations)
        .set({ balanceCents: sql`${pretendOrganizations.balanceCents} + ${row.cents}` })
        .where(eq(pretendOrganizations.id, row.toId));
      const [approved] = await tx
        .update(pretendTransfers)
        .set({ status: "completed" })
        .where(byId)
        .returning();
      return asTransfer(approved!);
    });
  }

  async donations(accessToken: string, organizationId: string, since: string) {
    await this.checkMember(accessToken, organizationId);
    const rows = await this.db
      .select()
      .from(pretendDonations)
      .where(gte(pretendDonations.donatedOn, since))
      .orderBy(desc(pretendDonations.donatedOn));
    return rows.map((row) => ({
      id: row.id,
      donorId: row.donorId,
      text: `${row.donorName}\n${row.message}`,
      cents: row.cents,
      on: row.donatedOn,
      refunded: row.refunded,
    }));
  }
}

const asTransfer = (row: typeof pretendTransfers.$inferSelect): Transfer => ({
  id: `xfr_${row.id}`,
  transactionId: `txn_${row.id}`,
  cents: row.cents,
  toId: row.toId,
  name: row.name,
  status: row.status === "rejected" ? "failed" : row.status,
});
