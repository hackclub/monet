import type { Bill, TransferStatus } from "./bills";
import { addDays, scheduleFor, type Schedule } from "./calendar";

export type Source = {
  id: string;
  autopay: boolean;
  /** The most to charge in one cycle, or null for no limit. */
  capCents: number | null;
  /** Paid or on its way from this source this cycle. */
  chargedCents: number;
};

export type Funding = {
  /** Set just for this member. It wins over the payer's own sources. */
  member: Source | null;
  primary: Source | null;
  backup: Source | null;
};

export type Attempt = { role: "first" | "backup"; status: TransferStatus };
export type Chargeable = { bill: Bill; funding: Funding; attempts: Attempt[] };

export type Batch = {
  sourceId: string;
  role: Attempt["role"];
  kind: Bill["kind"];
  cents: number;
  billIds: string[];
};
/** Not charged. The payer has to act, and with no source at all they get an HCB donation link. */
export type Hold = {
  billIds: string[];
  sourceId: string | null;
  reason: "no_source" | "autopay_off" | "over_cap";
};

/** The first match wins. Null means a donation link. */
export const firstSource = ({ member, primary, backup }: Funding) => member ?? primary ?? backup;

/** Null when there is no backup, or when it is the source that was already tried. */
export function backupSource(funding: Funding) {
  const { backup } = funding;
  return backup && backup.id !== firstSource(funding)?.id ? backup : null;
}

/** Upgrades and new seats start on the day they are requested, with the usual gaps after that. */
function chargeDates(bill: Bill, renewsOn: string): Pick<Schedule, "primary" | "retry" | "backup"> {
  if (bill.kind === "renewal") return scheduleFor(renewsOn, bill.billedOn);
  const primary = bill.billedOn;
  return { primary, retry: addDays(primary, 2), backup: addDays(primary, 3) };
}

/**
 * Decides what to charge today. Run it once a day. If a day was missed, it carries on from where it
 * stopped, one try a day, instead of skipping a source.
 */
export function planCharges(items: Chargeable[], today: string, renewsOn: string) {
  const batches: Batch[] = [];
  const holds: Hold[] = [];
  const planned = new Map<string, number>();

  /** Charges a group in one transfer, or not at all. Returns why not. */
  const tryCharge = (source: Source, role: Attempt["role"], group: Chargeable[]) => {
    const { kind } = group[0]!.bill;
    const cents = group.reduce((sum, { bill }) => sum + bill.cents, 0);
    const already = source.chargedCents + (planned.get(source.id) ?? 0);
    // Someone just asked for an upgrade or new seat, so only renewals need autopay.
    if (kind === "renewal" && !source.autopay) return "autopay_off";
    if (source.capCents !== null && already + cents > source.capCents) return "over_cap";
    planned.set(source.id, (planned.get(source.id) ?? 0) + cents);
    const billIds = group.map(({ bill }) => bill.id);
    batches.push({ sourceId: source.id, role, kind, cents, billIds });
    return null;
  };

  const ready = items.filter(
    ({ bill, attempts }) =>
      bill.status === "open" &&
      attempts.every((a) => a.status === "failed") &&
      (bill.kind !== "renewal" || today < scheduleFor(renewsOn, bill.billedOn).renewal),
  );
  const forBackup: Chargeable[] = [];
  const forFirst: Chargeable[] = [];
  for (const item of ready) {
    const dates = chargeDates(item.bill, renewsOn);
    const failures = item.attempts.filter((a) => a.role === "first").length;
    if (failures >= 2) {
      if (today >= dates.backup) forBackup.push(item);
    } else if (today >= (failures === 0 ? dates.primary : dates.retry)) forFirst.push(item);
  }

  for (const [source, group] of groupBySource(forFirst, firstSource)) {
    const reason = source ? tryCharge(source, "first", group) : "no_source";
    if (!reason) continue;
    // A source that cannot be charged is treated like one that failed: the backup has its turn.
    const [toBackup, held] = split(
      group,
      (item) =>
        backupSource(item.funding) !== null && today >= chargeDates(item.bill, renewsOn).backup,
    );
    forBackup.push(...toBackup);
    if (held.length > 0) holds.push(hold(held, source, reason));
  }

  const untried = forBackup.filter(({ attempts }) => !attempts.some((a) => a.role === "backup"));
  for (const [source, group] of groupBySource(untried, backupSource)) {
    const reason = source ? tryCharge(source, "backup", group) : "no_source";
    if (reason) holds.push(hold(group, source, reason));
  }
  return { batches, holds };
}

const hold = (group: Chargeable[], source: Source | null, reason: Hold["reason"]): Hold => ({
  billIds: group.map(({ bill }) => bill.id),
  sourceId: source?.id ?? null,
  reason,
});

function split<T>(items: T[], test: (item: T) => boolean): [T[], T[]] {
  return [items.filter(test), items.filter((item) => !test(item))];
}

/** Renewals share one transfer for each source. Everything else is charged on its own. */
function groupBySource(items: Chargeable[], pick: (funding: Funding) => Source | null) {
  const groups = new Map<string, [Source | null, Chargeable[]]>();
  for (const item of items) {
    const source = pick(item.funding);
    const alone = item.bill.kind !== "renewal" || !source;
    const key = alone ? `bill:${item.bill.id}` : `source:${source.id}`;
    const group = groups.get(key);
    if (group) group[1].push(item);
    else groups.set(key, [source, [item]]);
  }
  return [...groups.values()];
}
