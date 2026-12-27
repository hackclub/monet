import { type Seat } from "~/lib/seats";
import { addDays, addMonths } from "./calendar";
import type { Prices } from "./prices";
import { refundedCents, type Refund } from "./refunds";

/** How many months can be paid for at once. There is no discount, because Claude gives none. */
export const PLAN_MONTHS = [6, 12] as const;
export type PlanMonths = (typeof PLAN_MONTHS)[number];

export type PaidPlan = {
  id: string;
  accountId: string;
  seat: Seat;
  cents: number;
  months: number;
  /** The first renewal it pays for. */
  coversFrom: string;
};
export type Coverage = PaidPlan & {
  monthlyCents: number;
  /** The first renewal it does not pay for. */
  until: string;
};

/** Months that were refunded are no longer covered. A refund still waiting can be called off. */
export function coverageOf(plan: PaidPlan, refunds: Refund[]): Coverage {
  const monthlyCents = plan.cents / plan.months;
  const gone = refundedCents(
    plan.id,
    refunds.filter((refund) => refund.status !== "waiting"),
  );
  const left = Math.floor((plan.cents - gone) / monthlyCents);
  return { ...plan, monthlyCents, until: addMonths(plan.coversFrom, left) };
}

export const covers = (plan: Coverage, renewsOn: string) =>
  plan.coversFrom <= renewsOn && renewsOn < plan.until;

/**
 * What plans take off each seat's renewal. It is the price of the planned seat today, not when it
 * was bought, so a higher price is never billed on top and a bigger seat owes only the difference.
 */
export const planCredits = (plans: Coverage[], renewsOn: string, prices: Prices) =>
  new Map(plans.filter((plan) => covers(plan, renewsOn)).map((p) => [p.accountId, prices[p.seat]]));

/** Renewals still to come that a plan has paid for. */
export function centsNotUsed(plan: Coverage, today: string) {
  let months = 0;
  for (let day = plan.coversFrom; day < plan.until; day = addMonths(day, 1))
    if (day > today) months++;
  return months * plan.monthlyCents;
}

/** A new monthly donation should arrive by now, with two days to spare. Until then, wait for it. */
export const isDonationExpected = (lastPaidOn: string | null, today: string) =>
  lastPaidOn !== null && today <= addDays(addMonths(lastPaidOn, 1), 2);

/**
 * Fills in HCB's donation page. HCB copies the donor's name onto every charge of a monthly donation
 * but the message onto the first one only, so the code goes in both.
 */
export function donationLink(
  page: string,
  { donor, code, cents, monthly }: { donor: string; code: string; cents: number; monthly: boolean },
) {
  const url = new URL(page);
  if (monthly) url.searchParams.set("monthly", "true");
  url.searchParams.set("amount", String(cents));
  url.searchParams.set("name", `${donor} [${code}]`);
  url.searchParams.set("message", `Claude seat [${code}]`);
  // They get a seat for it, so it is not a tax-deductible gift.
  url.searchParams.set("goods", "true");
  return url.toString();
}

/** The one code in a donation's name and message. Two different codes could mean anyone. */
export function donationCode(text: string) {
  const codes = new Set([...text.matchAll(/\[(CM-\d+)\]/g)].map((match) => match[1]!));
  return codes.size === 1 ? [...codes][0]! : null;
}
