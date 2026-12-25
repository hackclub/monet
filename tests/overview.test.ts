import { expect, test } from "bun:test";

import { copy } from "../src/lib/copy";
import { daysBetween, formatCents, formatDay } from "../src/lib/format";
import { buildStatement, splitSchedule } from "../src/lib/statement";
import { createCaller } from "../src/server/api/root";

const data = await createCaller({
  viewer: { id: "robin", personId: "robin", name: "Robin Vale", role: "sponsor" },
  db: null as never,
  today: "2027-01-13",
  via: "web",
}).overview.get();

test("the statement groups seats by source and leaves out people who pay for themselves", () => {
  const s = buildStatement(data);
  expect(s.groups.map((g) => [g.source.id, g.cents])).toEqual([
    ["lighthouse", 4800],
    ["maps", 4000],
  ]);
  expect(s.cents).toBe(8800);
  expect(s.seats).toBe(3);
  expect(s.waiting.map((m) => m.id)).toEqual(["juno"]);
  expect(s.selfPaying.map((m) => m.id)).toEqual(["wren"]);
});

test("the sample schedule matches the offsets in docs/DECISIONS.md", () => {
  const { steps, renewsOn, chargesOn } = data.cycle;
  expect(steps.map((s) => daysBetween(s.on, renewsOn))).toEqual([14, 11, 9, 8, 6, 5, 0]);
  expect<string | undefined>(steps.find((s) => s.id === "primary")?.on).toBe(chargesOn);
});

test("sample bill codes start with CM-", () => {
  for (const bill of data.recentBills) expect(bill.code).toStartWith("CM-");
});

test("money and dates are formatted without drifting", () => {
  expect(formatCents(1859)).toBe("$18.59");
  expect(formatDay("2027-01-01")).toBe("Jan 1");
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
