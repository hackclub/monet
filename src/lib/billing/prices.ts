import { daysBetween } from "~/lib/format";
import { SEAT_CENTS, type Seat } from "~/lib/seats";
import { fullDaysLeft, type Cycle } from "./calendar";

export type Prices = Record<Seat, number>;

/**
 * What a new or better seat costs for the rest of the cycle, in whole cents. `from` is null for
 * someone who has no seat yet. On the last day of a cycle it costs nothing.
 *
 * This copies Claude: the monthly difference × the full days left ÷ the days in the cycle. Anthropic
 * gives no formula, only an example, which a test repeats. New seats are said to be prorated too.
 * https://support.claude.com/en/articles/9267289
 */
export function proratedCents(
  from: Seat | null,
  to: Seat,
  cycle: Cycle,
  today: string,
  prices: Prices = SEAT_CENTS,
) {
  const difference = prices[to] - (from ? prices[from] : 0);
  if (difference <= 0) throw new RangeError("Only a new or better seat is charged mid-cycle");
  if (today < cycle.startsOn || today >= cycle.renewsOn)
    throw new RangeError("That day is not in this cycle");
  const days = daysBetween(cycle.startsOn, cycle.renewsOn);
  return Math.round((difference * fullDaysLeft(cycle, today)) / days);
}
