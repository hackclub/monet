import { afterAll, beforeAll, expect, test } from "bun:test";

import { copy } from "../src/lib/copy";
import { daysBetween, formatCents, formatDay, parseDollars } from "../src/lib/format";
import { buildStatement, splitSchedule } from "../src/lib/statement";
import { createCaller } from "../src/server/api/root";
import { seed } from "../src/server/sample/seed";
import type { OverviewData } from "../src/server/views/pages";
import { createDatabase } from "./database";

const TODAY = "2027-01-13";
let database: Awaited<ReturnType<typeof createDatabase>>;
let data: OverviewData;
let ids: Record<string, string>;
const overviewOf = (name: string, role: "member" | "sponsor" = "member") =>
  createCaller({
    viewer: { id: name, personId: ids[name]!, name, role },
    db: database.db,
    today: TODAY,
    via: "web",
  }).pages.overview();

beforeAll(async () => {
  database = await createDatabase("overview");
  ids = await seed(database.db, TODAY);
  data = await overviewOf("Robin Vale", "sponsor");
});
afterAll(() => database?.drop());

test("the statement adds up the seats the viewer pays for and shows who still has to pay", () => {
  const s = buildStatement(data);
  expect(s.groups.map((g) => [g.label, g.cents])).toEqual([["Lighthouse Program", 8800]]);
  expect([s.cents, s.seats, s.sources]).toEqual([8800, 3, 1]);
  expect(s.waiting.map((m) => m.name)).toEqual(["Juno Park"]);
  expect(s.selfPaying.map((m) => m.name)).toEqual(["Wren Abbey"]);
  // A suspended seat is not on the next bill.
  expect(JSON.stringify(s.groups)).not.toContain("Ola Finch");
});

test("a member sees their own seat, who pays for it, and nobody else", async () => {
  const theirs = await overviewOf("Theo Lind");
  const s = buildStatement(theirs);
  expect(theirs.seats.map((seat) => seat.name)).toEqual(["Theo Lind"]);
  expect(s.own?.payer.name).toBe("Robin Vale");
  expect([s.cents, s.groups.length, theirs.recentBills.length]).toEqual([0, 0, 0]);
  // Which HCB organization the sponsor uses is not theirs to see.
  expect(JSON.stringify(theirs)).not.toContain("Lighthouse Program");
});

test("someone who pays for themselves is billed, by donation link when they have no source", async () => {
  const s = buildStatement(await overviewOf("Juno Park"));
  expect(s.groups.map((g) => [g.label, g.cents])).toEqual([[null, 800]]);
});

test("the schedule matches the offsets in docs/DECISIONS.md", () => {
  const { steps, renewsOn, chargesOn } = data.cycle;
  expect(steps.map((s) => daysBetween(s.on, renewsOn))).toEqual([14, 11, 9, 8, 6, 5, 0]);
  expect<string | undefined>(steps.find((s) => s.id === "primary")?.on).toBe(chargesOn);
});

test("recent bills are the viewer's own, newest first, with CM- codes", () => {
  expect(data.recentBills.length).toBeGreaterThan(0);
  for (const bill of data.recentBills) {
    expect(bill.code).toStartWith("CM-");
    expect(bill.payer).toBe("Robin Vale");
  }
  const days = data.recentBills.map((bill) => bill.on);
  expect(days).toEqual(days.toSorted().toReversed());
});

test("money and dates are formatted without drifting", () => {
  expect(formatCents(1859)).toBe("$18.59");
  expect(formatDay("2027-01-01")).toBe("Jan 1");
  expect(["200", "12.5", "$0.07", " 19.99 "].map(parseDollars)).toEqual([20000, 1250, 7, 1999]);
  expect(["", "-1", "1e3", "1.234", "1,000", "abc"].map(parseDollars)).toEqual(
    Array(6).fill(undefined),
  );
});

test("the name is always written Hack Club", () => {
  expect(JSON.stringify(copy)).not.toMatch(/hackclub|HackClub|Hackclub/);
});

test("the schedule shows three usual dates and keeps the rest for failed charges", () => {
  const { usual, ifUnpaid } = splitSchedule(data.cycle.steps);
  expect(usual.map((s) => s.id)).toEqual(["created", "primary", "renewal"]);
  expect(ifUnpaid.map((s) => s.id)).toEqual(["retry", "backup", "notice", "grace"]);
});

test("nobody is shown as waiting before bills go out or after renewal", () => {
  for (const today of ["2027-01-11", "2027-01-26"]) {
    const s = buildStatement({ ...data, today });
    expect(s.waiting).toEqual([]);
    expect(s.selfPaying).toHaveLength(2);
  }
});
