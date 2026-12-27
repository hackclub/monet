// What the pages show about seats and bills. Reads only: every change goes through ~/server/actions.
import { and, asc, desc, eq, inArray, isNull, ne, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { atLeast } from "~/lib/roles";
import { planRenewalBills, seatAtRenewal, type Bill } from "~/lib/billing/bills";
import { cycleOn, fullDaysLeft, scheduleFor, type StepId } from "~/lib/billing/calendar";
import { firstSource } from "~/lib/billing/charges";
import { proratedCents } from "~/lib/billing/prices";
import { donationLink, planCredits, type PlanMonths } from "~/lib/billing/plans";
import type { Refund } from "~/lib/billing/refunds";
import { readPrices } from "~/server/actions/core";
import { usableSources } from "~/server/actions/payments";
import { readPlans } from "~/server/actions/plans";
import { getHcb } from "~/server/hcb";
import type { Context, Viewer } from "~/server/api/trpc";
import {
  bills,
  claudeAccounts,
  cycles,
  fundingSources,
  memberships,
  monthlyDonations,
  people,
  refunds,
  teams,
} from "~/server/db/schema";

export type ViewContext = Pick<Context, "db" | "today"> & { viewer: Viewer };

const payers = alias(people, "payers");
const sponsors = alias(people, "sponsors");

/** Everyone on a team now who matches, with what they owe for the next renewal. */
export async function seatViews({ db, today, viewer }: ViewContext, where?: SQL) {
  const rows = await db
    .select({
      account: claudeAccounts,
      membership: memberships,
      name: people.name,
      hcaId: people.hcaId,
      team: teams,
      sponsor: sponsors.name,
      payer: payers.name,
    })
    .from(memberships)
    .innerJoin(claudeAccounts, eq(claudeAccounts.id, memberships.accountId))
    .innerJoin(people, eq(people.id, claudeAccounts.personId))
    .innerJoin(teams, eq(teams.id, memberships.teamId))
    .innerJoin(payers, eq(payers.id, memberships.payerId))
    .innerJoin(sponsors, eq(sponsors.id, teams.sponsorId))
    .where(and(isNull(memberships.endsAt), where))
    .orderBy(asc(people.name), asc(claudeAccounts.id));
  if (rows.length === 0) return [];

  const { renewsOn } = cycleOn(today);
  const accountIds = rows.map((row) => row.account.id);
  const payerIds = [...new Set(rows.map((row) => row.membership.payerId))];
  const [prices, billRows, refundRows, sources, plans, monthly] = await Promise.all([
    readPrices(db),
    db
      .select({ bill: bills })
      .from(bills)
      .innerJoin(cycles, eq(cycles.id, bills.cycleId))
      .where(and(inArray(bills.accountId, accountIds), eq(cycles.renewsOn, renewsOn))),
    db
      .select({ refund: refunds })
      .from(refunds)
      .innerJoin(bills, eq(bills.id, refunds.billId))
      .where(inArray(bills.accountId, accountIds)),
    usableSources(db, inArray(fundingSources.personId, payerIds)),
    readPlans(db, accountIds),
    db
      .select()
      .from(monthlyDonations)
      .where(
        and(inArray(monthlyDonations.accountId, accountIds), ne(monthlyDonations.status, "ended")),
      ),
  ]);
  const allRefunds: Refund[] = refundRows.map(({ refund }) => ({
    ...refund,
    cents: refund.amountCents,
  }));

  const credits = planCredits(plans, renewsOn, prices);

  return rows.map(({ account, membership, name, hcaId, team, sponsor, payer }) => {
    const { payerId } = membership;
    const mine = billRows.flatMap(({ bill }) =>
      bill.accountId === account.id ? [{ ...bill, cents: bill.amountCents } satisfies Bill] : [],
    );
    const renewals = mine.filter((bill) => bill.kind === "renewal");
    // The same rule the billing job uses, so the page and the bill cannot disagree.
    const plan = planRenewalBills([{ ...account, payerId }], renewals, allRefunds, prices, credits);
    const open = renewals.find((bill) => bill.status === "open" && !plan.cancel.includes(bill.id));
    const owedCents = plan.create[0]?.cents ?? plan.amend[0]?.cents ?? open?.cents ?? 0;
    const midCycle = mine.find(
      (bill) =>
        (bill.kind === "upgrade" || bill.kind === "new_seat") &&
        ["open", "charging"].includes(bill.status),
    );
    const unpaidPlan = mine.find(
      (bill) => bill.kind === "plan" && ["open", "charging"].includes(bill.status),
    );
    const donation = monthly.find((row) => row.accountId === account.id);
    const find = (test: (source: (typeof sources)[number]) => boolean) =>
      sources.find((source) => source.personId === payerId && test(source)) ?? null;
    const source = firstSource({
      member: asSource(find((s) => s.id === membership.fundingOverrideId)),
      primary: asSource(find((s) => s.rank === 1)),
      backup: asSource(find((s) => s.rank === 2)),
    });
    const schedule = scheduleFor(renewsOn, open?.billedOn);
    return {
      id: account.id,
      personId: account.personId,
      name,
      email: account.claudeEmail,
      status: account.status,
      /** The seat they have or have paid for, or the one a new member is waiting for. */
      seat: account.goalSeat ?? account.seat ?? midCycle?.seat ?? null,
      renewalSeat: account.renewalSeat,
      upgradeTo: midCycle?.kind === "upgrade" ? midCycle.seat : null,
      /** Months ahead that are billed but not paid yet. */
      openPlan: (unpaidPlan?.months ?? null) as PlanMonths | null,
      /** The first renewal that months paid ahead do not cover. */
      paidUntil: plans.find((p) => p.accountId === account.id && p.until > today)?.until ?? null,
      donation: donation ? (donation.status as "waiting" | "active") : null,
      /** Where to start the monthly donation. Only the donor gets it. */
      donationLink:
        donation?.status === "waiting" && donation.payerId === viewer.personId
          ? donationLink(getHcb(db).donationPage, {
              donor: viewer.name,
              code: donation.code,
              cents: donation.amountCents,
              monthly: true,
            })
          : null,
      /** Whether this person has signed in to Monet and it knows the seat is theirs. */
      linked: hcaId !== null,
      renews: seatAtRenewal({ ...account, payerId }) !== null,
      team: { id: team.id, name: team.name, sponsorId: team.sponsorId, sponsor },
      purpose: membership.purpose,
      payer: { id: payerId, name: payer },
      // Which HCB organization pays is between the payer and the operators.
      source: source &&
        (payerId === viewer.personId || atLeast(viewer.role, "operator")) && {
          id: source.id,
          label: sources.find((s) => s.id === source.id)!.label,
          override: membership.fundingOverrideId !== null,
        },
      owedCents,
      payment: renewals.some((bill) => bill.status === "charging")
        ? ("review" as const)
        : owedCents === 0 &&
            (credits.has(account.id) || renewals.some((bill) => bill.status === "paid"))
          ? ("paid" as const)
          : ("due" as const),
      chargesOn: schedule.primary,
      graceOn: schedule.grace,
      suspendedOn: schedule.renewal,
    };
  });
}
export type SeatView = Awaited<ReturnType<typeof seatViews>>[number];

type SourceRow = typeof fundingSources.$inferSelect;
const asSource = (row: SourceRow | null) =>
  row && { id: row.id, autopay: row.autopay, capCents: row.monthlyCapCents, chargedCents: 0 };

export function cycleView(today: string) {
  const { renewsOn } = cycleOn(today);
  const schedule = scheduleFor(renewsOn);
  const steps = (Object.keys(schedule) as StepId[]).map((id) => ({ id, on: schedule[id] }));
  return { renewsOn, chargesOn: schedule.primary, steps };
}
export type CycleView = ReturnType<typeof cycleView>;

/** What a seat costs each month, and what a new or better one would cost today. */
export async function priceView({ db, today }: ViewContext) {
  const monthly = await readPrices(db);
  const cycle = cycleOn(today);
  return {
    monthly,
    renewsOn: cycle.renewsOn,
    daysLeft: fullDaysLeft(cycle, today),
    today: {
      standard: proratedCents(null, "standard", cycle, today, monthly),
      premium: proratedCents(null, "premium", cycle, today, monthly),
      upgrade: proratedCents("standard", "premium", cycle, today, monthly),
    },
  };
}
export type PriceView = Awaited<ReturnType<typeof priceView>>;

/** Newest first. Canceled bills are left out, since nobody has to do anything about them. */
export async function billViews({ db }: ViewContext, where: SQL | undefined, limit: number) {
  const rows = await db
    .select({ bill: bills, name: people.name, payer: payers.name, renewsOn: cycles.renewsOn })
    .from(bills)
    .innerJoin(cycles, eq(cycles.id, bills.cycleId))
    .innerJoin(claudeAccounts, eq(claudeAccounts.id, bills.accountId))
    .innerJoin(people, eq(people.id, claudeAccounts.personId))
    .innerJoin(payers, eq(payers.id, bills.payerId))
    .where(and(inArray(bills.status, ["open", "charging", "paid"]), where))
    .orderBy(desc(bills.billedOn), desc(bills.code))
    .limit(limit);
  return rows.map(({ bill, name, payer, renewsOn }) => ({
    id: bill.id,
    code: bill.code,
    kind: bill.kind,
    seat: bill.seat,
    cents: bill.amountCents,
    status: bill.status as "open" | "charging" | "paid",
    hold: bill.status === "open" ? bill.hold : null,
    on: bill.billedOn,
    name,
    payer,
    renewsOn,
  }));
}
export type BillView = Awaited<ReturnType<typeof billViews>>[number];
