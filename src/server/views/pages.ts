// One function for each page. Each returns only what the viewer may see.
import { and, asc, desc, eq, exists, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { cycleOn } from "~/lib/billing/calendar";
import { covers, donationLink } from "~/lib/billing/plans";
import { dayInNewYork, daysBetween } from "~/lib/format";
import { decide } from "~/lib/permissions";
import { atLeast } from "~/lib/roles";
import { copy } from "~/lib/copy";
import { SEAT_LIMIT } from "~/lib/seats";
import { refuse } from "~/server/actions/core";
import { paidByTransfer } from "~/server/actions/money";
import { usableSources } from "~/server/actions/payments";
import { readPlans } from "~/server/actions/plans";
import { readMismatches } from "~/server/actions/queue";
import { countTakenSeats } from "~/server/actions/seats";
import {
  auditLog,
  bills,
  claudeAccounts,
  claudeMembers,
  cycles,
  donations,
  fundingSources,
  hcbConnections,
  linkRequests,
  mcpRequests,
  memberships,
  outbox,
  paymentBatchBills,
  paymentBatches,
  people,
  refunds,
  seatRequests,
  seatTasks,
  teamMoves,
  teams,
  user,
} from "~/server/db/schema";
import { authorize } from "~/server/api/trpc";
import { getHcb } from "~/server/hcb";
import { readConnections } from "~/server/mcp/grants";
import type { Notice } from "~/server/slack";
import { billViews, cycleView, priceView, seatViews, type ViewContext } from "./seats";

const RECENT = 5;
const LONG_LIST = 100;

export async function overviewPage(ctx: ViewContext) {
  const me = ctx.viewer.personId;
  const [seats, recentBills, prices, [asked]] = await Promise.all([
    seatViews(
      ctx,
      or(eq(claudeAccounts.personId, me), eq(memberships.payerId, me), eq(teams.sponsorId, me)),
    ),
    billViews(ctx, eq(bills.payerId, me), RECENT),
    priceView(ctx),
    ctx.db
      .select({ email: linkRequests.claudeEmail, status: linkRequests.status })
      .from(linkRequests)
      .where(eq(linkRequests.personId, me))
      .orderBy(desc(linkRequests.createdAt))
      .limit(1),
  ]);
  return {
    today: ctx.today,
    /** The Claude email they last said is theirs. */
    asked: asked ?? null,
    viewer: { personId: me, name: ctx.viewer.name, sponsor: atLeast(ctx.viewer.role, "sponsor") },
    seats,
    recentBills,
    prices,
    cycle: cycleView(ctx.today),
  };
}
export type OverviewData = Awaited<ReturnType<typeof overviewPage>>;

const fromTeams = alias(teams, "from_teams");
const toTeams = alias(teams, "to_teams");

async function moveViews({ db, viewer }: ViewContext, onlyMine: boolean) {
  const me = viewer.personId;
  const rows = await db
    .select({ move: teamMoves, name: people.name, from: fromTeams, to: toTeams })
    .from(teamMoves)
    .innerJoin(claudeAccounts, eq(claudeAccounts.id, teamMoves.accountId))
    .innerJoin(people, eq(people.id, claudeAccounts.personId))
    .innerJoin(fromTeams, eq(fromTeams.id, teamMoves.fromTeamId))
    .innerJoin(toTeams, eq(toTeams.id, teamMoves.toTeamId))
    .where(
      and(
        eq(teamMoves.status, "waiting"),
        onlyMine ? or(eq(fromTeams.sponsorId, me), eq(toTeams.sponsorId, me)) : undefined,
      ),
    )
    .orderBy(asc(teamMoves.createdAt));
  return rows.map(({ move, name, from, to }) => ({
    id: move.id,
    name,
    from: from.name,
    to: to.name,
    asked: dayInNewYork(move.createdAt),
    waitingOn: move.fromAcceptedAt ? to.name : from.name,
    // Whoever asked has already said yes, so only the other side can accept.
    canAccept:
      atLeast(viewer.role, "operator") ||
      (from.sponsorId === me && !move.fromAcceptedAt) ||
      (to.sponsorId === me && !move.toAcceptedAt),
  }));
}
export type MoveView = Awaited<ReturnType<typeof moveViews>>[number];

const holders = alias(people, "holders");
/** People who say a Claude email is theirs. A sponsor sees only those for seats on their team. */
async function linkViews({ db, viewer }: ViewContext, onlyMine: boolean) {
  const me = viewer.personId;
  const rows = await db
    .select({
      request: linkRequests,
      name: people.name,
      role: people.role,
      login: user.email,
      accountId: claudeAccounts.id,
      holder: holders,
      team: teams,
      listed: claudeMembers.seat,
    })
    .from(linkRequests)
    .innerJoin(people, eq(people.id, linkRequests.personId))
    .leftJoin(user, eq(user.personId, people.id))
    .leftJoin(claudeAccounts, eq(claudeAccounts.claudeEmail, linkRequests.claudeEmail))
    .leftJoin(holders, eq(holders.id, claudeAccounts.personId))
    .leftJoin(
      memberships,
      and(eq(memberships.accountId, claudeAccounts.id), isNull(memberships.endsAt)),
    )
    .leftJoin(teams, eq(teams.id, memberships.teamId))
    .leftJoin(claudeMembers, eq(claudeMembers.email, linkRequests.claudeEmail))
    .where(
      and(
        eq(linkRequests.status, "waiting"),
        onlyMine
          ? and(eq(teams.sponsorId, me), isNull(holders.hcaId), ne(linkRequests.personId, me))
          : undefined,
      ),
    )
    .orderBy(asc(linkRequests.createdAt));
  return rows.map(({ request, name, role, login, accountId, holder, team, listed }) => ({
    id: request.id,
    name,
    login,
    email: request.claudeEmail,
    /** What accepting would do, or why it cannot be accepted. */
    state: accountId
      ? team
        ? holder!.hcaId
          ? ("taken" as const)
          : ("ready" as const)
        : ("none" as const)
      : listed
        ? ("no_team" as const)
        : ("none" as const),
    /** Who the seat is for now, as their sponsor typed it. */
    holder: holder?.name ?? null,
    team: team?.name ?? null,
    canSponsor: atLeast(role, "sponsor"),
    mine: request.personId === me,
  }));
}
export type LinkView = Awaited<ReturnType<typeof linkViews>>[number];

/** What the dialogs for a seat need to offer: prices, teams to move to, and sources to pay from. */
async function choices(ctx: ViewContext, sourcesOf?: string) {
  const [prices, allTeams, sources] = await Promise.all([
    priceView(ctx),
    ctx.db.select({ id: teams.id, name: teams.name }).from(teams).orderBy(asc(teams.name)),
    ctx.db
      .select({
        id: fundingSources.id,
        label: fundingSources.label,
        personId: fundingSources.personId,
      })
      .from(fundingSources)
      .where(sourcesOf ? eq(fundingSources.personId, sourcesOf) : undefined)
      .orderBy(asc(fundingSources.rank)),
  ]);
  return { prices, teams: allTeams, sources };
}
export type Choices = Awaited<ReturnType<typeof choices>>;

export async function teamPage(ctx: ViewContext) {
  const me = ctx.viewer.personId;
  const mine = eq(teams.sponsorId, me);
  const [seats, moves, links, requests, options] = await Promise.all([
    seatViews(ctx, mine),
    moveViews(ctx, true),
    linkViews(ctx, true),
    ctx.db
      .select({ id: seatRequests.id, seat: seatRequests.seat, name: people.name })
      .from(seatRequests)
      .innerJoin(claudeAccounts, eq(claudeAccounts.id, seatRequests.accountId))
      .innerJoin(people, eq(people.id, claudeAccounts.personId))
      .innerJoin(
        memberships,
        and(eq(memberships.accountId, claudeAccounts.id), isNull(memberships.endsAt)),
      )
      .innerJoin(teams, eq(teams.id, memberships.teamId))
      .where(and(eq(seatRequests.status, "waiting"), mine))
      .orderBy(asc(seatRequests.createdAt)),
    choices(ctx, me),
  ]);
  return { seats, moves, links, requests, options, me };
}
export type TeamData = Awaited<ReturnType<typeof teamPage>>;

export async function billingPage(ctx: ViewContext) {
  const me = ctx.viewer.personId;
  const { renewsOn } = cycleOn(ctx.today);
  const [billRows, sources, usable, [connection], charged] = await Promise.all([
    billViews(ctx, eq(bills.payerId, me), LONG_LIST),
    ctx.db
      .select()
      .from(fundingSources)
      .where(eq(fundingSources.personId, me))
      .orderBy(asc(fundingSources.rank), asc(fundingSources.label)),
    usableSources(ctx.db, eq(fundingSources.personId, me)),
    ctx.db.select().from(hcbConnections).where(eq(hcbConnections.personId, me)),
    ctx.db
      .select({
        sourceId: paymentBatches.sourceId,
        cents: sql<number>`sum(${paymentBatches.amountCents})::int`,
      })
      .from(paymentBatches)
      .innerJoin(cycles, eq(cycles.id, paymentBatches.cycleId))
      .innerJoin(fundingSources, eq(fundingSources.id, paymentBatches.sourceId))
      .where(
        and(
          eq(cycles.renewsOn, renewsOn),
          eq(fundingSources.personId, me),
          ne(paymentBatches.status, "failed"),
        ),
      )
      .groupBy(paymentBatches.sourceId),
  ]);
  const page = getHcb(ctx.db).donationPage;
  const hasSource = usable.some((source) => source.rank !== null);
  return {
    hcb: !connection
      ? ("none" as const)
      : connection.brokenAt
        ? ("broken" as const)
        : ("connected" as const),
    bills: billRows.map((bill) => ({
      ...bill,
      /** Paying by card is for people without an HCB organization to charge. */
      payLink:
        bill.status === "open" && !hasSource
          ? donationLink(page, {
              donor: ctx.viewer.name,
              code: bill.code,
              cents: bill.cents,
              monthly: false,
            })
          : null,
    })),
    sources: sources.map(({ id, label, rank, monthlyCapCents, autopay }) => ({
      id,
      label,
      rank: rank as 1 | 2 | null,
      monthlyCapCents,
      autopay,
      chargedCents: charged.find((row) => row.sourceId === id)?.cents ?? 0,
    })),
  };
}
export type BillingData = Awaited<ReturnType<typeof billingPage>>;

const reviewers = alias(people, "reviewers");
const host = (url: string) => new URL(url).host.replace(/^www\./, "").toLowerCase();

async function mcpViews({ db }: ViewContext) {
  const rows = await db
    .select({ request: mcpRequests, requester: people.name, reviewer: reviewers.name })
    .from(mcpRequests)
    .innerJoin(people, eq(people.id, mcpRequests.requesterId))
    .leftJoin(reviewers, eq(reviewers.id, mcpRequests.reviewerId))
    .orderBy(asc(mcpRequests.createdAt));
  return rows.map(({ request, requester, reviewer }) => ({
    ...request,
    asked: dayInNewYork(request.createdAt),
    requester,
    reviewer,
    /** An older request, not declined, for the same name or the same web address. */
    duplicateOf:
      rows.find(
        ({ request: other }) =>
          other.id !== request.id &&
          other.status !== "declined" &&
          other.createdAt <= request.createdAt &&
          (other.name.toLowerCase() === request.name.toLowerCase() ||
            host(other.url) === host(request.url)),
      )?.request.name ?? null,
  }));
}
export type McpView = Awaited<ReturnType<typeof mcpViews>>[number];

export async function mcpServersPage(ctx: ViewContext) {
  const [all, apps] = await Promise.all([mcpViews(ctx), readConnections(ctx.db, ctx.viewer.id)]);
  return {
    /** What this person connected to Monet itself. */
    apps,
    servers: all
      .filter((r) => r.status === "approved")
      .map(({ id, name, url, owner, dataAccess }) => ({ id, name, url, owner, dataAccess })),
    mine: all
      .filter((r) => r.requesterId === ctx.viewer.personId && r.status !== "approved")
      .map(({ id, name, asked, status }) => ({ id, name, asked, status })),
  };
}
export type McpServersData = Awaited<ReturnType<typeof mcpServersPage>>;

export async function mcpRequestsPage(ctx: ViewContext) {
  const all = await mcpViews(ctx);
  return {
    waiting: all.filter((r) => r.status === "waiting"),
    answered: all.filter((r) => r.status !== "waiting").toReversed(),
    canApprove: atLeast(ctx.viewer.role, "owner"),
  };
}
export type McpRequestsData = Awaited<ReturnType<typeof mcpRequestsPage>>;

const messageWords = (payload: Notice) =>
  copy.slack[payload.notice as keyof typeof copy.slack]?.(payload).text ?? null;

/** Someone's own seat, their own actions, and their team while each person was on it. */
export async function activityPage(ctx: ViewContext) {
  const { db, viewer } = ctx;
  const me = viewer.personId;
  const everything = atLeast(viewer.role, "operator");
  const onMyTeamThen = exists(
    db
      .select({ one: sql`1` })
      .from(memberships)
      .innerJoin(teams, eq(teams.id, memberships.teamId))
      .where(
        and(
          eq(teams.sponsorId, me),
          eq(memberships.accountId, auditLog.target),
          // The end comes from the app's clock and the entry from the database's, so allow a minute.
          lte(memberships.startsAt, sql`${auditLog.createdAt} + interval '1 minute'`),
          or(
            isNull(memberships.endsAt),
            gte(memberships.endsAt, sql`${auditLog.createdAt} - interval '1 minute'`),
          ),
        ),
      ),
  );
  const mySeat = inArray(
    auditLog.target,
    db
      .select({ id: claudeAccounts.id })
      .from(claudeAccounts)
      .where(eq(claudeAccounts.personId, me)),
  );
  const myMcp = inArray(
    auditLog.target,
    db.select({ id: mcpRequests.id }).from(mcpRequests).where(eq(mcpRequests.requesterId, me)),
  );
  const actors = alias(people, "actors");
  const receivers = alias(people, "receivers");
  const receiver = sql`${outbox.payload}->>'to'`;
  const [changes, messages] = await Promise.all([
    db
      .select({
        entry: auditLog,
        actor: actors.name,
        member: people.name,
        server: mcpRequests.name,
      })
      .from(auditLog)
      .leftJoin(actors, eq(actors.id, auditLog.actorId))
      .leftJoin(bills, eq(bills.id, auditLog.target))
      .leftJoin(refunds, eq(refunds.id, auditLog.target))
      .leftJoin(mcpRequests, eq(mcpRequests.id, auditLog.target))
      .leftJoin(
        claudeAccounts,
        or(eq(claudeAccounts.id, auditLog.target), eq(claudeAccounts.id, bills.accountId)),
      )
      .leftJoin(people, eq(people.id, claudeAccounts.personId))
      .where(everything ? undefined : or(eq(auditLog.actorId, me), mySeat, myMcp, onMyTeamThen))
      .orderBy(desc(auditLog.createdAt))
      .limit(LONG_LIST),
    db
      .select({ message: outbox, to: receivers.name })
      .from(outbox)
      .innerJoin(receivers, sql`${receivers.id} = ${receiver}`)
      .where(and(eq(outbox.channel, "slack"), everything ? undefined : sql`${receiver} = ${me}`))
      .orderBy(desc(outbox.createdAt))
      .limit(LONG_LIST),
  ]);
  return [
    ...changes.map(({ entry, actor, member, server }) => ({
      id: entry.id,
      type: "change" as const,
      what: entry.action,
      who: actor,
      about: member ?? server,
      at: entry.createdAt,
      sent: true,
      text: null,
    })),
    ...messages.map(({ message, to }) => ({
      id: message.id,
      type: "message" as const,
      what: String((message.payload as Record<string, unknown>).notice),
      who: null,
      about: to,
      at: message.createdAt,
      sent: message.sentAt !== null,
      text: messageWords(message.payload as Notice),
    })),
  ]
    .toSorted((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, LONG_LIST)
    .map(({ at, ...item }) => ({ ...item, on: dayInNewYork(at) }));
}
export type ActivityItem = Awaited<ReturnType<typeof activityPage>>[number];

export async function queuePage(ctx: ViewContext) {
  const { db, today, viewer } = ctx;
  const age = (created: Date) => Math.max(0, daysBetween(dayInNewYork(created), today));
  const [tasks, unpaid, refundRows, moves, links, list, toCheck, allTeams, oddDonations] =
    await Promise.all([
      db
        .select({
          task: seatTasks,
          name: people.name,
          email: claudeAccounts.claudeEmail,
          purpose: memberships.purpose,
        })
        .from(seatTasks)
        .innerJoin(claudeAccounts, eq(claudeAccounts.id, seatTasks.accountId))
        .innerJoin(people, eq(people.id, claudeAccounts.personId))
        .leftJoin(
          memberships,
          and(eq(memberships.accountId, claudeAccounts.id), isNull(memberships.endsAt)),
        )
        .where(eq(seatTasks.status, "open"))
        .orderBy(asc(seatTasks.createdAt)),
      db
        .select({ bill: bills, name: people.name })
        .from(bills)
        .innerJoin(claudeAccounts, eq(claudeAccounts.id, bills.accountId))
        .innerJoin(people, eq(people.id, claudeAccounts.personId))
        .where(
          and(
            inArray(bills.kind, ["upgrade", "new_seat"]),
            inArray(bills.status, ["open", "charging"]),
            isNull(bills.seatTaskId),
          ),
        )
        .orderBy(asc(bills.createdAt)),
      db
        .select({ refund: refunds, bill: bills, name: people.name })
        .from(refunds)
        .innerJoin(bills, eq(bills.id, refunds.billId))
        .innerJoin(people, eq(people.id, bills.payerId))
        .where(eq(refunds.status, "waiting"))
        .orderBy(asc(refunds.createdAt)),
      moveViews(ctx, false),
      linkViews(ctx, false),
      readMismatches(db),
      db.$count(seatTasks, eq(seatTasks.status, "clicked")),
      db.select({ id: teams.id, name: teams.name }).from(teams).orderBy(asc(teams.name)),
      db
        .select()
        .from(donations)
        .where(and(isNull(donations.billId), isNull(donations.closedById)))
        .orderBy(asc(donations.receivedOn)),
    ]);
  const byTransfer = await Promise.all(refundRows.map(({ bill }) => paidByTransfer(db, bill.id)));
  return {
    ...list,
    donations: oddDonations.map((row) => ({
      id: row.hcbDonationId,
      code: row.code ?? "",
      cents: row.amountCents,
      on: row.receivedOn,
    })),
    /** Changes an admin says are done, which the next member list checks. */
    toCheck,
    teams: allTeams,
    tasks: tasks.map(({ task, name, email, purpose }) => ({
      id: task.id,
      action: task.action,
      from: task.fromSeat,
      to: task.toSeat,
      name,
      email,
      // Only someone new needs explaining.
      purpose: task.action === "invite" ? purpose : null,
      days: age(task.createdAt),
      reopened: task.reopenedOn !== null,
    })),
    unpaid: unpaid.map(({ bill, name }) => ({
      id: bill.id,
      code: bill.code,
      kind: bill.kind as "upgrade" | "new_seat",
      seat: bill.seat,
      cents: bill.amountCents,
      name,
    })),
    refunds: refundRows.map(({ refund, bill, name }, i) => ({
      id: refund.id,
      cents: refund.amountCents,
      reason: refund.reason,
      code: bill.code,
      to: name,
      mine: bill.payerId === viewer.personId,
      /** A card donation can only be refunded in HCB itself. */
      byHand: !byTransfer[i],
      refused: refund.refusedOn !== null,
    })),
    moves,
    links,
  };
}
export type QueueData = Awaited<ReturnType<typeof queuePage>>;

export async function membersPage(ctx: ViewContext) {
  const [seats, options] = await Promise.all([seatViews(ctx), choices(ctx)]);
  return { seats, options, me: ctx.viewer.personId };
}
export type MembersData = Awaited<ReturnType<typeof membersPage>>;

/** One person's seat, and what the viewer may change about it. */
export async function memberProfile(ctx: ViewContext, accountId: string) {
  const { role, personId: me } = ctx.viewer;
  const [seat] = await seatViews(ctx, eq(claudeAccounts.id, accountId));
  if (!seat) return refuse("noSuchMember", "NOT_FOUND");
  const target = {
    own: seat.personId === me,
    selfPaying: seat.payer.id === seat.personId,
    sponsored: seat.team.sponsorId === me,
  };
  authorize(ctx.viewer, "viewSeat", target);
  const operator = atLeast(role, "operator");
  const manage = decide(role, "manageMember", target) === "allow";
  const [options, recentBills] = await Promise.all([
    manage
      ? choices(ctx, operator ? undefined : me)
      : priceView(ctx).then((prices) => ({ prices, teams: [], sources: [] })),
    // Bills are between the payer and whoever runs the team.
    billViews(
      ctx,
      and(eq(bills.accountId, accountId), manage ? undefined : eq(bills.payerId, me)),
      RECENT,
    ),
  ]);
  return {
    seat,
    options,
    bills: recentBills,
    me,
    operator,
    manage,
    /** Undefined when they may not change the seat. */
    changeSeat: manage ? ("allow" as const) : decide(role, "changeOwnSeat", target),
  };
}

/** How much work waits for an admin, for the admin overview and the sidebar. */
export async function waitingCounts(ctx: ViewContext) {
  const [queue, mcp] = await Promise.all([
    queuePage(ctx),
    ctx.db.$count(mcpRequests, eq(mcpRequests.status, "waiting")),
  ]);
  return {
    tasks: queue.tasks.length,
    oldestDays: queue.tasks[0]?.days ?? 0,
    moves: queue.moves.length,
    links: queue.links.length,
    refunds: queue.refunds.length + queue.donations.length,
    mismatches: queue.mismatches.length + queue.unknown.length,
    mcp,
  };
}

export async function adminPage(ctx: ViewContext) {
  const { db, today } = ctx;
  const { renewsOn } = cycleOn(today);
  const failed = exists(
    db
      .select({ one: sql`1` })
      .from(paymentBatchBills)
      .innerJoin(paymentBatches, eq(paymentBatches.id, paymentBatchBills.batchId))
      .where(and(eq(paymentBatchBills.billId, bills.id), eq(paymentBatches.status, "failed"))),
  );
  const [seats, taken, prices, queue, [cycle], money, plans] = await Promise.all([
    seatViews(ctx),
    countTakenSeats(db),
    priceView(ctx),
    waitingCounts(ctx),
    db.select().from(cycles).where(eq(cycles.renewsOn, renewsOn)),
    db
      .select({
        status: bills.status,
        failed: sql<boolean>`${failed}`,
        cents: sql<number>`sum(${bills.amountCents})::int`,
      })
      .from(bills)
      .innerJoin(cycles, eq(cycles.id, bills.cycleId))
      .where(
        and(eq(cycles.renewsOn, renewsOn), ne(bills.status, "canceled"), ne(bills.kind, "plan")),
      )
      .groupBy(bills.status, sql`2`),
    readPlans(db),
  ]);
  const sum = (test: (row: (typeof money)[number]) => boolean) =>
    money.filter(test).reduce((total, row) => total + row.cents, 0);
  // Months paid ahead count toward the renewal they are for, not the day the money came.
  const ahead = plans
    .filter((plan) => covers(plan, renewsOn))
    .reduce((total, plan) => total + plan.monthlyCents, 0);
  const collected = sum((row) => row.status === "paid") + ahead;
  const active = seats.filter((s) => s.status === "active");
  const byTeam = Map.groupBy(seats, (seat) => seat.team.id);
  return {
    renewsOn,
    seats: {
      limit: SEAT_LIMIT,
      taken,
      standard: active.filter((s) => s.seat === "standard").length,
      premium: active.filter((s) => s.seat === "premium").length,
      waiting: taken - active.length,
    },
    queue,
    money: {
      due: sum((row) => row.status !== "paid"),
      failed: sum((row) => row.status === "open" && row.failed),
      collected,
      invoice: cycle?.invoiceCents ?? null,
    },
    teams: [...byTeam.values()]
      .map((members) => ({
        ...members[0]!.team,
        members: members.length,
        cents: members.reduce(
          (total, m) => total + (m.renews && m.seat ? prices.monthly[m.renewalSeat ?? m.seat] : 0),
          0,
        ),
        unpaid: members.filter((m) => m.owedCents > 0).length,
      }))
      .toSorted((a, b) => b.cents - a.cents || a.name.localeCompare(b.name)),
  };
}
export type AdminData = Awaited<ReturnType<typeof adminPage>>;
