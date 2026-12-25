const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const formatCents = (cents: number) => money.format(cents / 100);

// Dates are plain calendar days, so they are formatted in UTC to avoid shifting by a day.
const parseDay = (day: string) => new Date(`${day}T00:00:00Z`);
const short = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const long = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
export const formatDay = (day: string) => short.format(parseDay(day));
export const formatLongDay = (day: string) => long.format(parseDay(day));
export const daysBetween = (from: string, to: string) =>
  Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000);

/** Billing days follow Hack Club HQ's clock, not the server's. */
const newYork = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const dayInNewYork = (now: Date) => newYork.format(now);
