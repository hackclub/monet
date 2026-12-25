import { describe, expect, test } from "bun:test";

import {
  billNotices,
  billStatusAfter,
  finalNotices,
  planRenewalBills,
  seatAtRenewal,
  unpaidAccounts,
  type Account,
  type Bill,
  type TransferStatus,
} from "../src/lib/billing/bills";
import {
  addDays,
  cycleOn,
  GRACE_DAYS,
  isCollecting,
  scheduleFor,
} from "../src/lib/billing/calendar";
import {
  backupSource,
  firstSource,
  planCharges,
  type Attempt,
  type Chargeable,
  type Funding,
  type Source,
} from "../src/lib/billing/charges";
import { proratedCents } from "../src/lib/billing/prices";
import { daysBetween } from "../src/lib/format";

const RENEWS = "2027-01-26";
const cycle = { startsOn: "2026-12-26", renewsOn: RENEWS };

const account = (over: Partial<Account> = {}): Account => ({
  id: "kit",
  payerId: "robin",
  status: "active",
  seat: "standard",
  goalSeat: null,
  renewalSeat: null,
  ...over,
});
const bill = (over: Partial<Bill> = {}): Bill => ({
  id: "b1",
  accountId: "kit",
  payerId: "robin",
  kind: "renewal",
  cents: 800,
  status: "open",
  billedOn: "2027-01-10",
  ...over,
});
const source = (id: string, over: Partial<Source> = {}): Source => ({
  id,
  autopay: true,
  capCents: null,
  chargedCents: 0,
  ...over,
});
const funding = (over: Partial<Funding> = {}): Funding => ({
  member: null,
  primary: source("main"),
  backup: source("spare"),
  ...over,
});
const item = (over: Partial<Chargeable> = {}): Chargeable => ({
  bill: bill(),
  funding: funding(),
  attempts: [],
  ...over,
});
const failed = (role: Attempt["role"]): Attempt => ({ role, status: "failed" });

describe("calendar", () => {
  test("the whole loop ends 7 days before Claude charges us", () => {
    expect(scheduleFor(RENEWS)).toEqual({
      created: "2027-01-10",
      primary: "2027-01-13",
      retry: "2027-01-15",
      backup: "2027-01-16",
      notice: "2027-01-18",
      grace: "2027-01-19",
      renewal: "2027-01-26",
    });
    expect(GRACE_DAYS).toBe(7);
  });

  test("the renewal day starts the next cycle, across years and leap days", () => {
    expect(cycleOn("2027-01-25")).toEqual(cycle);
    expect(cycleOn("2027-01-26")).toEqual({ startsOn: "2027-01-26", renewsOn: "2027-02-26" });
    expect(cycleOn("2026-12-31")).toEqual(cycle);
    expect(cycleOn("2028-02-29")).toEqual({ startsOn: "2028-02-26", renewsOn: "2028-03-26" });
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  test("a renewal day that some months lack is refused", () => {
    for (const day of [0, 29, 31, 1.5]) expect(() => cycleOn("2027-01-01", day)).toThrow();
  });

  test("a late bill keeps two days before its charge, and every step before suspension", () => {
    for (let days = 0; days <= 30; days++) {
      const billedOn = addDays(RENEWS, -days);
      const s = scheduleFor(RENEWS, billedOn);
      expect(daysBetween(s.created, s.primary)).toBeGreaterThanOrEqual(2);
      expect(s.created >= billedOn).toBe(true);
      const order = [s.created, s.primary, s.retry, s.backup, s.notice, s.grace, s.renewal];
      expect(order.toSorted()).toEqual(order);
      expect(s.renewal >= RENEWS).toBe(true);
    }
    // Added 8 days before renewal: every step still fits before the seats renew.
    expect(scheduleFor(RENEWS, "2027-01-18")).toMatchObject({
      primary: "2027-01-20",
      retry: "2027-01-22",
      backup: "2027-01-23",
      notice: "2027-01-25",
      renewal: RENEWS,
    });
  });

  test("collecting runs from the day bills go out until the day before renewal", () => {
    const s = scheduleFor(RENEWS);
    const days = ["2027-01-09", "2027-01-10", "2027-01-25", "2027-01-26"];
    expect(days.map((day) => isCollecting(s, day))).toEqual([false, true, true, false]);
  });
});

describe("prices", () => {
  test.each([
    // 3200 × 18 ÷ 31 = 1858.06, rounded up
    ["standard", "premium", "2027-01-08", 1859],
    ["standard", "premium", "2026-12-26", 3200],
    // 3200 ÷ 31 = 103.2
    ["standard", "premium", "2027-01-25", 104],
    // 800 × 18 ÷ 31 = 464.5
    [null, "standard", "2027-01-08", 465],
    [null, "premium", "2026-12-26", 4000],
  ] as const)("%s to %s on %s", (from, to, day, cents) => {
    expect(proratedCents(from, to, cycle, day)).toBe(cents);
  });

  test("downgrades and days outside the cycle are refused", () => {
    expect(() => proratedCents("premium", "standard", cycle, "2027-01-08")).toThrow();
    expect(() => proratedCents("premium", "premium", cycle, "2027-01-08")).toThrow();
    expect(() => proratedCents("standard", "premium", cycle, RENEWS)).toThrow();
    expect(() => proratedCents("standard", "premium", cycle, "2026-12-25")).toThrow();
  });
});

describe("renewal bills", () => {
  test("a paid upgrade still in the queue renews at Premium, and a downgrade at Standard", () => {
    expect(seatAtRenewal(account({ goalSeat: "premium" }))).toBe("premium");
    expect(seatAtRenewal(account({ seat: "premium", renewalSeat: "standard" }))).toBe("standard");
  });

  test("only people who hold a paid seat are billed", () => {
    const billed = (
      [
        "requested",
        "awaiting_payment",
        "queued",
        "invited",
        "active",
        "suspended",
        "removed",
      ] as const
    ).filter((status) => seatAtRenewal(account({ status })) !== null);
    expect(billed).toEqual(["queued", "invited", "active"]);
  });

  test("someone added after bills went out still gets one, and nobody gets two", () => {
    const accounts = [
      account(),
      account({ id: "new", status: "queued", seat: null, goalSeat: "premium" }),
    ];
    expect(planRenewalBills(accounts, [bill()])).toEqual({
      create: [{ accountId: "new", payerId: "robin", cents: 4000 }],
      amend: [],
      cancel: [],
    });
  });

  test("suspending, removing or deleting someone cancels only what is unpaid", () => {
    for (const status of ["suspended", "removed"] as const)
      expect(planRenewalBills([account({ status })], [bill()]).cancel).toEqual(["b1"]);
    expect(planRenewalBills([], [bill()]).cancel).toEqual(["b1"]);
    for (const status of ["paid", "charging"] as const)
      expect(planRenewalBills([account({ status: "removed" })], [bill({ status })]).cancel).toEqual(
        [],
      );
  });

  test("an upgrade changes an open bill, and adds the difference to a paid one", () => {
    const upgraded = [account({ goalSeat: "premium" })];
    expect(planRenewalBills(upgraded, [bill()]).amend).toEqual([
      { billId: "b1", payerId: "robin", cents: 4000 },
    ]);
    for (const status of ["paid", "charging"] as const)
      expect(planRenewalBills(upgraded, [bill({ status })])).toEqual({
        create: [{ accountId: "kit", payerId: "robin", cents: 3200 }],
        amend: [],
        cancel: [],
      });
  });

  test("a new payer takes over an open bill", () => {
    expect(planRenewalBills([account({ payerId: "theo" })], [bill()]).amend).toEqual([
      { billId: "b1", payerId: "theo", cents: 800 },
    ]);
  });

  test("a paid downgrade gives nothing back, and other kinds of bill are left alone", () => {
    const nothing = { create: [], amend: [], cancel: [] };
    const down = account({ seat: "premium", renewalSeat: "standard" });
    expect(planRenewalBills([down], [bill({ cents: 4000, status: "paid" })])).toEqual(nothing);
    expect(planRenewalBills([account()], [bill(), bill({ id: "u", kind: "upgrade" })])).toEqual(
      nothing,
    );
  });

  test("a bill is paid only when HCB says completed, and a timeout is never tried again", () => {
    const all: TransferStatus[] = ["completed", "pending", "unknown", "failed"];
    expect(all.map(billStatusAfter)).toEqual(["paid", "charging", "charging", "open"]);
  });
});

describe("notices", () => {
  const bills = [
    bill(),
    bill({ id: "b2", accountId: "theo", cents: 4000 }),
    bill({ id: "b3", accountId: "juno", payerId: "juno" }),
    bill({ id: "b4", accountId: "wren", payerId: "wren", status: "paid" }),
  ];

  test("each payer gets one message with their total", () => {
    expect(billNotices(bills)).toEqual([
      { payerId: "robin", cents: 4800, billIds: ["b1", "b2"] },
      { payerId: "juno", cents: 800, billIds: ["b3"] },
    ]);
  });

  test("the final notice reaches the payer and the member, once each", () => {
    expect(finalNotices(bills, (id) => id).map((n) => n.personIds)).toEqual([
      ["robin", "kit"],
      ["robin", "theo"],
      ["juno"],
    ]);
  });

  test("a transfer in review suspends nobody, and a paid Standard seat is kept", () => {
    expect(
      unpaidAccounts([
        bill(),
        bill({ id: "b2", accountId: "theo", status: "charging" }),
        bill({ id: "b3", accountId: "juno", status: "paid" }),
        bill({ id: "b4", accountId: "juno", cents: 3200 }),
        bill({ id: "b5", accountId: "wren", status: "canceled" }),
        bill({ id: "b6", accountId: "ash", kind: "upgrade" }),
      ]),
    ).toEqual({ suspend: ["kit"], keepPaidSeat: ["juno"] });
  });
});

describe("charges", () => {
  const plan = (items: Chargeable[], day: string) => planCharges(items, day, RENEWS);

  test("the first match wins: member, primary, backup, then a donation link", () => {
    const own = source("own");
    expect(firstSource(funding({ member: own }))?.id).toBe("own");
    expect(firstSource(funding())?.id).toBe("main");
    expect(firstSource(funding({ primary: null }))?.id).toBe("spare");
    expect(firstSource({ member: null, primary: null, backup: null })).toBeNull();
    expect(backupSource(funding({ primary: null }))).toBeNull();
  });

  test("renewals share one transfer per source, and upgrades go alone", () => {
    const items = [
      item(),
      item({ bill: bill({ id: "b2", cents: 4000 }) }),
      item({ bill: bill({ id: "b3" }), funding: funding({ member: source("own") }) }),
      item({ bill: bill({ id: "b4", kind: "upgrade", cents: 1859 }) }),
    ];
    const { batches, holds } = plan(items, "2027-01-13");
    expect(holds).toEqual([]);
    expect(batches.map((b) => [b.sourceId, b.kind, b.cents, b.billIds])).toEqual([
      ["main", "renewal", 4800, ["b1", "b2"]],
      ["own", "renewal", 800, ["b3"]],
      ["main", "upgrade", 1859, ["b4"]],
    ]);
  });

  test("nothing is charged early, after renewal, or while a transfer is unsettled", () => {
    const nothing = { batches: [], holds: [] };
    expect(plan([item()], "2027-01-12")).toEqual(nothing);
    expect(plan([item()], RENEWS)).toEqual(nothing);
    for (const status of ["paid", "charging", "canceled"] as const)
      expect(plan([item({ bill: bill({ status }) })], "2027-01-13")).toEqual(nothing);
    for (const status of ["pending", "unknown", "completed"] as const)
      expect(plan([item({ attempts: [{ role: "first", status }] })], "2027-01-20")).toEqual(
        nothing,
      );
  });

  test("with autopay off, or over the cap, the payer is asked and the backup waits its turn", () => {
    const off = item({ funding: funding({ primary: source("main", { autopay: false }) }) });
    expect(plan([off], "2027-01-13")).toEqual({
      batches: [],
      holds: [{ billIds: ["b1"], sourceId: "main", reason: "autopay_off" }],
    });
    expect(plan([off], "2027-01-16").batches).toMatchObject([
      { sourceId: "spare", role: "backup" },
    ]);

    const capped = funding({
      primary: source("main", { capCents: 4000, chargedCents: 3201 }),
      backup: null,
    });
    expect(plan([item({ funding: capped })], "2027-01-16").holds).toEqual([
      { billIds: ["b1"], sourceId: "main", reason: "over_cap" },
    ]);
  });

  test("a cap counts everything planned the same day", () => {
    const capped = funding({ primary: source("main", { capCents: 1000 }) });
    const up = (id: string) =>
      item({ bill: bill({ id, kind: "upgrade", cents: 600 }), funding: capped });
    const { batches, holds } = plan([up("u1"), up("u2")], "2027-01-10");
    expect(batches.map((b) => b.billIds)).toEqual([["u1"]]);
    expect(holds.map((h) => h.reason)).toEqual(["over_cap"]);
  });

  test("someone with no HCB organization gets a donation link", () => {
    const none = item({ funding: { member: null, primary: null, backup: null } });
    expect(plan([none], "2027-01-13").holds).toEqual([
      { billIds: ["b1"], sourceId: null, reason: "no_source" },
    ]);
  });

  /** Runs the daily job over a whole cycle, and returns what was tried on which day. */
  function run(outcome: (sourceId: string, day: string) => TransferStatus, skip: string[] = []) {
    const it = item();
    const log: string[] = [];
    for (let day = "2027-01-08"; day <= "2027-01-28"; day = addDays(day, 1)) {
      if (skip.includes(day)) continue;
      for (const batch of plan([it], day).batches) {
        const status = outcome(batch.sourceId, day);
        log.push(`${day.slice(5)} ${batch.sourceId} ${status}`);
        it.attempts.push({ role: batch.role, status });
        it.bill.status = billStatusAfter(status);
      }
    }
    return log;
  }

  test("a failed primary is tried twice, then the backup is charged once", () => {
    expect(run((id) => (id === "main" ? "failed" : "completed"))).toEqual([
      "01-13 main failed",
      "01-15 main failed",
      "01-16 spare completed",
    ]);
  });

  test("if everything fails, trying stops before the grace week", () => {
    expect(run(() => "failed").at(-1)).toBe("01-16 spare failed");
  });

  test("a timeout never leads to a second transfer", () => {
    expect(run(() => "unknown")).toEqual(["01-13 main unknown"]);
  });

  test("a job that misses days carries on without skipping a source", () => {
    const missed = ["2027-01-13", "2027-01-14", "2027-01-15", "2027-01-16", "2027-01-17"];
    expect(run((id) => (id === "main" ? "failed" : "completed"), missed)).toEqual([
      "01-18 main failed",
      "01-19 main failed",
      "01-20 spare completed",
    ]);
  });

  test("the backup is not tried again after it failed", () => {
    const attempts = [failed("first"), failed("first"), failed("backup")];
    expect(plan([item({ attempts })], "2027-01-20")).toEqual({ batches: [], holds: [] });
  });
});
