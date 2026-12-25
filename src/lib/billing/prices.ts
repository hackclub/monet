import { daysBetween } from "~/lib/format";
import { SEAT_CENTS, type Seat } from "~/lib/seats";
import { daysLeft, type Cycle } from "./calendar";

export type Prices = Record<Seat, number>;

/**
 * What a new or better seat costs for the rest of the cycle, in whole cents, rounded up.
 * `from` is null for someone who has no seat yet.
 */
export function proratedCents(
  from: Seat | null,
  to: Seat,
  cycle: Cycle,
  today: string,
  prices: Prices = SEAT_CENTS,
) {
  const difference = prices[to] - (from ? prices[from] : 0);
  // A downgrade waits for renewal, and gives nothing back.
  if (difference <= 0) throw new RangeError("Only a new or better seat is charged mid-cycle");
  const total = daysBetween(cycle.startsOn, cycle.renewsOn);
  const left = daysLeft(cycle, today);
  if (left < 1 || left > total) throw new RangeError("That day is not in this cycle");
  return Math.ceil((difference * left) / total);
}
