import { daysBetween } from "~/lib/format";

// Days are plain "YYYY-MM-DD" strings, so no time zone can move them. They also sort as text.

export const RENEWAL_DAY = 26;
/** Collecting ends this many days before Claude charges us, and the rest is time to pay late. */
export const GRACE_DAYS = 5;

/** Days before the renewal that each step happens. */
export const STEP_DAYS = {
  created: 14,
  primary: 11,
  retry: 9,
  backup: 8,
  notice: 6,
  grace: GRACE_DAYS,
  renewal: 0,
} as const;
export type StepId = keyof typeof STEP_DAYS;
export type Schedule = Record<StepId, string>;
export type Cycle = { startsOn: string; renewsOn: string };

export function addDays(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The same day in another month, or that month's last day if it is shorter. */
export function addMonths(day: string, months: number) {
  const date = new Date(`${day}T00:00:00Z`);
  const wanted = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + months, 1);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(wanted, last));
  return date.toISOString().slice(0, 10);
}

const later = (a: string, b: string) => (a > b ? a : b);

/** The cycle a day falls in. The renewal day itself starts the next cycle. */
export function cycleOn(day: string, renewalDay = RENEWAL_DAY): Cycle {
  // Later days do not exist in every month, and nobody has said how Claude would treat them.
  if (!Number.isInteger(renewalDay) || renewalDay < 1 || renewalDay > 28)
    throw new RangeError("The renewal day must be from 1 to 28");
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  const inMonth = (offset: number) =>
    new Date(Date.UTC(year, month - 1 + offset, renewalDay)).toISOString().slice(0, 10);
  return date < renewalDay
    ? { startsOn: inMonth(-1), renewsOn: inMonth(0) }
    : { startsOn: inMonth(0), renewsOn: inMonth(1) };
}

/**
 * When each step happens for a renewal bill. `renewal` is the day an unpaid seat is suspended.
 *
 * A bill sent late, or changed after it was sent, keeps the same gaps between its steps. So nobody
 * is charged less than two days after hearing the amount, or suspended before every step has run.
 */
export function scheduleFor(renewsOn: string, billedOn?: string): Schedule {
  const usual = (step: StepId) => addDays(renewsOn, -STEP_DAYS[step]);
  const created = later(usual("created"), billedOn ?? "");
  const primary = later(usual("primary"), addDays(created, 2));
  const retry = later(usual("retry"), addDays(primary, 2));
  const backup = later(usual("backup"), addDays(retry, 1));
  const notice = later(usual("notice"), addDays(backup, 2));
  const grace = later(usual("grace"), addDays(notice, 1));
  return { created, primary, retry, backup, notice, grace, renewal: later(renewsOn, grace) };
}

/** Whether renewal bills are out and the seats have not renewed yet. */
export const isCollecting = (schedule: Schedule, today: string) =>
  schedule.created <= today && today < schedule.renewal;

/** Full days left in the cycle. Claude does not count the day of the change itself. */
export const fullDaysLeft = (cycle: Cycle, today: string) => daysBetween(today, cycle.renewsOn) - 1;
