import { and, eq, inArray, isNotNull, notExists, notInArray, sql } from "drizzle-orm";

import { proratedCents } from "~/lib/billing/prices";
import type { ClaudeMember } from "~/lib/claude-list";
import { SEAT_LIMIT, type Seat } from "~/lib/seats";
import { authorize } from "~/server/api/trpc";
import type { Db } from "~/server/db";
import {
  bills,
  claudeAccounts,
  claudeMembers,
  memberships,
  people,
  seatRequests,
  seatTasks,
} from "~/server/db/schema";
import { dropPlans, runningPlan, startPlan } from "./plans";
import {
  audit,
  currentCycle,
  enqueue,
  inTransaction,
  lockAccount,
  findTeam,
  ownTeam,
  readPrices,
  refuse,
  type ActionContext,
  type Scope,
  type Tx,
} from "./core";

export type Account = typeof claudeAccounts.$inferSelect;
type Found = Awaited<ReturnType<typeof lockAccount>>;
type Bill = typeof bills.$inferSelect;
type Task = typeof seatTasks.$inferSelect;

/** Any fixed number that no other lock in this database uses. */
const SEATS_LOCK = 6_663_802;
const HOLDS_SEAT = ["queued", "invited", "active"] as const;
export const holdsSeat = (account: Account) =>
  (HOLDS_SEAT as readonly string[]).includes(account.status);

/**
 * Seats that are used or promised. Someone being suspended or removed still counts until an admin
 * has done it in Claude. So does everyone with a seat in Claude whom Monet does not know.
 */
export async function countTakenSeats(tx: Tx | Db) {
  const leaving = tx
    .select({ id: seatTasks.accountId })
    .from(seatTasks)
    .where(and(eq(seatTasks.status, "open"), inArray(seatTasks.action, ["suspend", "remove"])));
  const known = await tx.$count(
    claudeAccounts,
    sql`${inArray(claudeAccounts.status, ["awaiting_payment", ...HOLDS_SEAT])} or ${inArray(claudeAccounts.id, leaving)}`,
  );
  return known + (await tx.$count(claudeMembers, isUnknown(tx)));
}

/** Has a seat in Claude, but nobody has put them on a team in Monet. */
export const isUnknown = (tx: Tx | Db) =>
  and(
    isNotNull(claudeMembers.seat),
    notExists(
      tx
        .select({ id: claudeAccounts.id })
        .from(claudeAccounts)
        .where(eq(claudeAccounts.claudeEmail, claudeMembers.email)),
    ),
  );

/** One caller at a time, so two people cannot both take the last seat. */
export const lockSeats = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(${SEATS_LOCK})`);

export async function openTask(tx: Tx, accountId: string) {
  const [task] = await tx
    .select()
    .from(seatTasks)
    .where(and(eq(seatTasks.accountId, accountId), eq(seatTasks.status, "open")));
  return task;
}

export async function addTask({ tx, today }: Scope, task: typeof seatTasks.$inferInsert) {
  const [created] = await tx.insert(seatTasks).values(task).returning();
  const { id, accountId, action, fromSeat, toSeat } = created!;
  await enqueue(tx, {
    channel: "claude",
    key: `seat-task:${id}`,
    payload: { accountId, action, fromSeat, toSeat, asked: today },
  });
  return created!;
}

/** Charged on its own. On the last day of a cycle there is nothing to pay. */
export async function billSeat(
  scope: Scope,
  account: Account,
  payerId: string,
  from: Seat | null,
  to: Seat,
) {
  const { tx, today } = scope;
  const cycle = await currentCycle(tx, today);
  const kind = from ? "upgrade" : "new_seat";
  const [bill] = await tx
    .insert(bills)
    .values({
      cycleId: cycle.id,
      accountId: account.id,
      payerId,
      kind,
      seat: to,
      amountCents: proratedCents(from, to, cycle, today, await readPrices(tx)),
      billedOn: today,
    })
    .returning();
  if (bill!.amountCents === 0) return settleBill(scope, bill!);
  await enqueue(tx, {
    channel: "slack",
    key: `bill:${bill!.id}`,
    payload: { to: payerId, notice: "bill", code: bill!.code, cents: bill!.amountCents },
  });
  return bill!;
}

// Every action locks the seat before anything that belongs to it, so two cannot block each other.

/** Marks a bill paid. Only call this once HCB says the transfer is completed. */
export async function settleBill(scope: Scope, bill: Bill): Promise<Bill> {
  const [paid] = await scope.tx
    .update(bills)
    .set({ status: "paid" })
    .where(eq(bills.id, bill.id))
    .returning();
  if (bill.kind === "plan") await startPlan(scope, paid!);
  else await deliver(scope, paid!);
  return paid!;
}

/** Puts a seat in the admin queue. Someone who has left by now gets no task, and so a refund. */
async function deliver(scope: Scope, bill: Bill) {
  const { tx, today } = scope;
  if (bill.kind === "renewal" || bill.seatTaskId) return;
  const { account } = await lockAccount(scope, bill.accountId);
  const isNew = bill.kind === "new_seat";
  if (isNew ? account.status !== "awaiting_payment" : !holdsSeat(account)) return;

  const waiting = await openTask(tx, account.id);
  let task: Task;
  if (waiting) {
    // Not done yet, so the admin can go straight to the final seat.
    const [updated] = await tx
      .update(seatTasks)
      .set({ toSeat: bill.seat })
      .where(eq(seatTasks.id, waiting.id))
      .returning();
    task = updated!;
  } else {
    task = await addTask(scope, {
      accountId: account.id,
      action: isNew ? "invite" : "change_seat",
      fromSeat: account.seat,
      toSeat: bill.seat,
      dueOn: today,
    });
  }
  await tx
    .update(claudeAccounts)
    .set({ goalSeat: bill.seat, ...(isNew && { status: "queued" as const }) })
    .where(eq(claudeAccounts.id, account.id));
  await tx.update(bills).set({ seatTaskId: task.id }).where(eq(bills.id, bill.id));
}

export type AddMember = {
  email: string;
  name?: string;
  seat: Seat;
  /** What they will use Claude for. Needed for anyone but the viewer. */
  purpose?: string;
  /** Who pays: the team's sponsor, or the new member. */
  payer: "sponsor" | "member";
  /** The viewer is adding their own seat. */
  self?: boolean;
  /** Only operators add to a team that is not theirs. */
  teamId?: string;
};

/** Puts someone who already has a seat in Claude on a team. They start paying at the next renewal. */
export async function adopt(
  scope: Scope,
  member: ClaudeMember,
  to: {
    team: { id: string; sponsorId: string };
    payer: "sponsor" | "member";
    /** Left out when an admin does it. The sponsor is asked for it afterwards. */
    purpose?: string | null;
    /** When Monet knows them already, such as for the viewer's own seat. */
    personId?: string;
    name?: string;
  },
) {
  const { tx } = scope;
  let { personId } = to;
  if (!personId) {
    const name = to.name?.trim() || member.name || member.email;
    const [person] = await tx.insert(people).values({ name }).returning();
    personId = person!.id;
  }
  const payerId = to.payer === "sponsor" ? to.team.sponsorId : personId;
  const [account] = await tx
    .insert(claudeAccounts)
    .values({
      personId,
      claudeEmail: member.email,
      status: member.status === "active" ? "active" : "invited",
      seat: member.seat,
    })
    .returning();
  await tx.insert(memberships).values({
    teamId: to.team.id,
    accountId: account!.id,
    payerId,
    purpose: to.purpose,
  });
  await audit(scope, {
    action: "member.adopt",
    target: account!.id,
    after: { teamId: to.team.id, payerId, seat: member.seat, purpose: to.purpose },
  });
  return account!;
}

/** Admins do this for people whose sponsor has not added them. */
export function adoptMembers(
  ctx: ActionContext,
  input: { emails: string[]; teamId: string; payer: "sponsor" | "member" },
) {
  return inTransaction(ctx, async (scope) => {
    const { tx } = scope;
    authorize(ctx.viewer, "workQueue");
    const team = await findTeam(tx, input.teamId);
    await lockSeats(tx);
    const emails = [...new Set(input.emails)];
    const found = await tx
      .select()
      .from(claudeMembers)
      .where(and(inArray(claudeMembers.email, emails), isUnknown(tx)));
    if (found.length !== emails.length) refuse("alreadyAdopted");
    for (const member of found) await adopt(scope, member, { team, payer: input.payer });
    return { count: found.length };
  });
}

export function setPurpose(ctx: ActionContext, input: { accountId: string; purpose: string }) {
  return inTransaction(ctx, async (scope) => {
    const found = await lockAccount(scope, input.accountId);
    authorize(ctx.viewer, "manageMember", found.target);
    return savePurpose(scope, found, input.purpose);
  });
}

/** Does not check who is asking. */
export async function savePurpose(scope: Scope, { account, membership }: Found, text: string) {
  if (!membership) return refuse("noActiveSeat");
  const purpose = text.trim() || refuse("noPurpose");
  await scope.tx.update(memberships).set({ purpose }).where(eq(memberships.id, membership.id));
  await audit(scope, {
    action: "member.purpose",
    target: account.id,
    before: { purpose: membership.purpose },
    after: { purpose },
  });
  return { purpose };
}

/** Someone who has signed in is named by Hack Club Auth, so only names a sponsor typed can change. */
export function renameMember(ctx: ActionContext, input: { accountId: string; name: string }) {
  return inTransaction(ctx, async (scope) => {
    const { account, target } = await lockAccount(scope, input.accountId);
    authorize(ctx.viewer, "manageMember", target);
    const name = input.name.trim() || refuse("noName");
    const [person] = await scope.tx
      .select()
      .from(people)
      .where(eq(people.id, account.personId))
      .for("update");
    if (person!.hcaId) return refuse("ownName");
    await scope.tx.update(people).set({ name }).where(eq(people.id, account.personId));
    await audit(scope, {
      action: "member.rename",
      target: account.id,
      before: { name: person!.name },
      after: { name },
    });
    return { name };
  });
}

export function addMember(ctx: ActionContext, input: AddMember) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    const team = input.teamId ? await findTeam(tx, input.teamId) : null;
    authorize(viewer, "manageMember", { sponsored: !team || team.sponsorId === viewer.personId });
    const toTeam = team ?? (await ownTeam(scope));
    const { id: teamId, sponsorId } = toTeam;
    await lockSeats(tx);

    const claudeEmail = input.email.trim().toLowerCase();
    const [known] = await tx
      .select({ id: claudeAccounts.id })
      .from(claudeAccounts)
      .where(eq(claudeAccounts.claudeEmail, claudeEmail));
    const [listed] = await tx
      .select()
      .from(claudeMembers)
      .where(and(eq(claudeMembers.email, claudeEmail), isUnknown(tx)));
    if (listed) {
      const { id: accountId } = await adopt(scope, listed, {
        team: toTeam,
        payer: input.payer,
        purpose: input.self ? null : input.purpose?.trim() || refuse("noPurpose"),
        personId: input.self ? viewer.personId : undefined,
        name: input.name,
      });
      const { cents } =
        input.seat === listed.seat
          ? { cents: 0 }
          : await applySeat(scope, await lockAccount(scope, accountId), input.seat);
      return { accountId, code: null, cents, had: listed.seat };
    }
    if ((await countTakenSeats(tx)) >= SEAT_LIMIT) refuse("noFreeSeats");
    const before = known && (await lockAccount(scope, known.id));
    if (before) {
      if (before.account.status !== "suspended" && before.account.status !== "removed")
        refuse("alreadyHasSeat");
      if (before.membership && before.membership.teamId !== teamId) refuse("onAnotherTeam");
      if (await openTask(tx, before.account.id)) refuse("stillLeaving");
    }

    let account: Account;
    if (before) {
      const [updated] = await tx
        .update(claudeAccounts)
        .set({
          status: "awaiting_payment",
          seat: null,
          goalSeat: null,
          renewalSeat: null,
          renewalSeatFrom: null,
        })
        .where(eq(claudeAccounts.id, before.account.id))
        .returning();
      account = updated!;
    } else {
      let personId = viewer.personId;
      if (!input.self) {
        const name = input.name?.trim() || claudeEmail;
        const [person] = await tx.insert(people).values({ name }).returning();
        personId = person!.id;
      }
      const [created] = await tx
        .insert(claudeAccounts)
        .values({ personId, claudeEmail, status: "awaiting_payment" })
        .returning();
      account = created!;
    }

    const isOwn = account.personId === viewer.personId;
    const purpose = isOwn ? null : input.purpose?.trim() || refuse("noPurpose");
    const payerId = input.payer === "sponsor" ? sponsorId : account.personId;
    if (before?.membership)
      await tx
        .update(memberships)
        .set({ payerId, fundingOverrideId: null, purpose })
        .where(eq(memberships.id, before.membership.id));
    else await tx.insert(memberships).values({ teamId, accountId: account.id, payerId, purpose });
    const bill = await billSeat(scope, account, payerId, null, input.seat);
    await audit(scope, {
      action: "member.add",
      target: account.id,
      before: before && { status: before.account.status },
      after: { teamId, payerId, seat: input.seat, purpose, bill: bill.code },
    });
    return { accountId: account.id, code: bill.code, cents: bill.amountCents, had: null };
  });
}

/** Upgrades are billed now. Downgrades wait for renewal. Asking for the current seat undoes either. */
async function applySeat(
  scope: Scope,
  { account, membership }: Awaited<ReturnType<typeof lockAccount>>,
  seat: Seat,
) {
  const { tx } = scope;
  if (!membership || !holdsSeat(account)) return refuse("noActiveSeat");
  const now = account.goalSeat ?? account.seat;
  if (!now) return refuse("noActiveSeat");
  const [upgrade] = await tx
    .select()
    .from(bills)
    .where(
      and(
        eq(bills.accountId, account.id),
        eq(bills.kind, "upgrade"),
        inArray(bills.status, ["open", "charging"]),
      ),
    )
    .for("update");
  if (upgrade?.status === "charging") refuse("upgradeBeingPaid");
  if (upgrade && upgrade.seat === seat) refuse("alreadyAsked");
  if (seat === now && !upgrade && !account.renewalSeat) refuse("sameSeat");
  const [plan] = await tx
    .select({ id: bills.id })
    .from(bills)
    .where(
      and(eq(bills.accountId, account.id), eq(bills.kind, "plan"), eq(bills.status, "charging")),
    );
  if (plan) refuse("planBeingPaid");
  if (upgrade) await tx.update(bills).set({ status: "canceled" }).where(eq(bills.id, upgrade.id));

  const prices = await readPrices(tx);
  const running = await runningPlan(scope, account.id);
  if (running && prices[seat] < prices[running.seat]) refuse("planLocksSeat");
  await dropPlans(scope, account.id);
  const renewalSeat = prices[seat] < prices[now] ? seat : null;
  const renewalSeatFrom = renewalSeat && (await currentCycle(tx, scope.today)).renewsOn;
  await tx
    .update(claudeAccounts)
    .set({ renewalSeat, renewalSeatFrom })
    .where(eq(claudeAccounts.id, account.id));
  const bill =
    prices[seat] > prices[now]
      ? await billSeat(scope, account, membership.payerId, now, seat)
      : null;
  await audit(scope, {
    action: "seat.change",
    target: account.id,
    before: { seat: now, renewalSeat: account.renewalSeat, canceledBill: upgrade?.code },
    after: { seat, renewalSeat, bill: bill?.code },
  });
  return {
    status: renewalSeat ? "scheduled" : bill ? "billed" : "undone",
    cents: bill?.amountCents ?? 0,
  } as const;
}

export function changeSeat(ctx: ActionContext, input: { accountId: string; seat: Seat }) {
  return inTransaction(ctx, async (scope) => {
    const found = await lockAccount(scope, input.accountId);
    const { account, team, target } = found;
    const action = target.own ? "changeOwnSeat" : "manageMember";
    if (authorize(ctx.viewer, action, target) === "allow")
      return applySeat(scope, found, input.seat);

    if (!team || !holdsSeat(account)) return refuse("noActiveSeat");
    if ((account.goalSeat ?? account.seat) === input.seat && !account.renewalSeat)
      refuse("sameSeat");
    const [request] = await scope.tx
      .insert(seatRequests)
      .values({ accountId: account.id, seat: input.seat, status: "waiting" })
      .onConflictDoNothing()
      .returning();
    if (!request) return refuse("alreadyAsked");
    await enqueue(scope.tx, {
      channel: "slack",
      key: `seat-request:${request.id}`,
      payload: { to: team.sponsorId, notice: "seat_request", requestId: request.id },
    });
    await audit(scope, { action: "seat.ask", target: account.id, after: { seat: input.seat } });
    return { status: "asked", cents: 0 } as const;
  });
}

export function answerSeatRequest(
  ctx: ActionContext,
  input: { requestId: string; accept: boolean },
) {
  return inTransaction(ctx, async (scope) => {
    const { tx } = scope;
    const byId = eq(seatRequests.id, input.requestId);
    const [asked] = await tx.select().from(seatRequests).where(byId);
    if (!asked) return refuse("noSuchRequest", "NOT_FOUND");
    const found = await lockAccount(scope, asked.accountId);
    // Read again now that nobody else can answer it.
    const [request = asked] = await tx.select().from(seatRequests).where(byId);
    authorize(ctx.viewer, "manageMember", found.target);
    if (request.status !== "waiting") refuse("alreadyAnswered");
    const status = input.accept ? "accepted" : "declined";
    await tx.update(seatRequests).set({ status }).where(eq(seatRequests.id, request.id));
    await audit(scope, {
      action: `seat.${status}`,
      target: request.accountId,
      after: { seat: request.seat },
    });
    if (input.accept) await applySeat(scope, found, request.seat);
    return { status } as const;
  });
}

/** Moves someone to a seat that needs no payment, as an admin task if Claude has to change. */
export async function moveToSeat(scope: Scope, account: Account, seat: Seat) {
  const { tx, today } = scope;
  const now = account.goalSeat ?? account.seat;
  const waiting = await openTask(tx, account.id);
  let pending = true;
  if (waiting && waiting.action === "change_seat" && waiting.fromSeat === seat) {
    // An admin has not started on the change, so there is nothing to undo in Claude.
    await tx.update(seatTasks).set({ status: "canceled" }).where(eq(seatTasks.id, waiting.id));
    pending = false;
  } else if (waiting) {
    await tx.update(seatTasks).set({ toSeat: seat }).where(eq(seatTasks.id, waiting.id));
  } else if (now !== seat) {
    const change = { action: "change_seat", fromSeat: now, toSeat: seat, dueOn: today } as const;
    await addTask(scope, { accountId: account.id, ...change });
  } else pending = account.goalSeat !== null;
  await tx
    .update(claudeAccounts)
    .set({ goalSeat: pending ? seat : null, renewalSeat: null, renewalSeatFrom: null })
    .where(eq(claudeAccounts.id, account.id));
  await audit(scope, {
    action: "seat.renew",
    target: account.id,
    before: { seat: now },
    after: { seat },
  });
}

export function endSeat(
  ctx: ActionContext,
  input: { accountId: string; how: "suspend" | "remove" },
) {
  return inTransaction(ctx, async (scope) => {
    const found = await lockAccount(scope, input.accountId);
    authorize(ctx.viewer, "manageMember", found.target);
    return leaveSeat(scope, found, input.how);
  });
}

/** Suspending keeps the person on the team. Removing ends that too. Neither refunds this month. */
export async function leaveSeat(
  scope: Scope,
  { account, membership }: Pick<Found, "account" | "membership">,
  how: "suspend" | "remove",
) {
  const { tx, today } = scope;
  const status = how === "suspend" ? "suspended" : "removed";
  if (account.status === "removed" || account.status === status) refuse("noActiveSeat");

  await dropPlans(scope, account.id);
  // A transfer that is already moving is left alone. If it completes, planRefunds returns it.
  const canceled = await tx
    .update(bills)
    .set({ status: "canceled" })
    .where(and(eq(bills.accountId, account.id), eq(bills.status, "open")))
    .returning({ code: bills.code });
  const waiting = await openTask(tx, account.id);
  if (waiting)
    await tx.update(seatTasks).set({ status: "canceled" }).where(eq(seatTasks.id, waiting.id));
  // Someone who was never invited is not in Claude, so there is nothing for an admin to do.
  const done = await tx.$count(
    seatTasks,
    and(eq(seatTasks.accountId, account.id), notInArray(seatTasks.status, ["open", "canceled"])),
  );
  if (account.seat || done > 0)
    await addTask(scope, {
      accountId: account.id,
      action: how,
      fromSeat: account.seat,
      dueOn: today,
    });
  await tx
    .update(claudeAccounts)
    .set({ status, goalSeat: null, renewalSeat: null, renewalSeatFrom: null })
    .where(eq(claudeAccounts.id, account.id));
  await tx
    .update(seatRequests)
    .set({ status: "declined" })
    .where(and(eq(seatRequests.accountId, account.id), eq(seatRequests.status, "waiting")));
  if (how === "remove" && membership)
    await tx
      .update(memberships)
      .set({ endsAt: new Date() })
      .where(eq(memberships.id, membership.id));
  await audit(scope, {
    action: `member.${how}`,
    target: account.id,
    before: { status: account.status, seat: account.seat, goalSeat: account.goalSeat },
    after: { status, canceledBills: canceled.map((b) => b.code) },
  });
  return { status } as const;
}

/** Lets an admin start on a seat before it is paid. The bill stays open and is still collected. */
export function openTaskEarly(ctx: ActionContext, input: { billId: string }) {
  return inTransaction(ctx, async (scope) => {
    authorize(ctx.viewer, "workQueue");
    const [found] = await scope.tx
      .select({ accountId: bills.accountId })
      .from(bills)
      .where(and(eq(bills.id, input.billId), inArray(bills.kind, ["upgrade", "new_seat"])));
    if (!found) return refuse("noSuchBill", "NOT_FOUND");
    await lockAccount(scope, found.accountId);
    const [bill] = await scope.tx
      .select()
      .from(bills)
      .where(eq(bills.id, input.billId))
      .for("update");
    if (!bill || bill.seatTaskId || !["open", "charging"].includes(bill.status))
      return refuse("alreadyAnswered");
    await deliver(scope, bill);
    await audit(scope, { action: "bill.override", target: bill.id, after: { code: bill.code } });
    return { code: bill.code };
  });
}
