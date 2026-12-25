import { expect, test } from "bun:test";

import { copy } from "../src/lib/copy";
import { daysBetween, formatCents, formatDay } from "../src/lib/format";
import { buildStatement, splitSchedule } from "../src/lib/statement";
import { createCaller } from "../src/server/api/root";

const data = await createCaller({
  viewer: { id: "robin", name: "Robin Vale", role: "sponsor" },
}).overview.get();

test("the statement groups seats by source and leaves out people who pay for themselves", () => {
  const s = buildStatement(data);
  expect(s.groups.map((g) => [g.source.id, g.cents])).toEqual([
    ["lighthouse", 4800],
    ["maps", 4000],
  ]);
  expect(s.cents).toBe(8800);
  expect(s.seats).toBe(3);
  expect(s.selfPaying.map((m) => m.id)).toEqual(["juno"]);
});

test("the sample schedule matches the offsets in docs/SCOPE.md", () => {
  const { steps, renewsOn, chargesOn } = data.cycle;
  expect(steps.map((s) => daysBetween(s.on, renewsOn))).toEqual([10, 7, 5, 4, 2, 1, 0]);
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
  expect(ifUnpaid.map((s) => s.id)).toEqual(["retry", "backup", "notice", "suspend"]);
});
