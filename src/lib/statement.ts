import { isCollecting, scheduleFor, type StepId } from "~/lib/billing/calendar";
import { SEAT_CENTS } from "~/lib/seats";
import type { Overview } from "~/server/sample/overview";

/** Groups the viewer's next bill by the HCB source each seat is charged to. */
export function buildStatement(data: Overview) {
  const groups = data.sources
    .map((source) => {
      const members = data.members.filter((m) => m.sourceId === source.id);
      return { source, members, cents: members.reduce((sum, m) => sum + SEAT_CENTS[m.seat], 0) };
    })
    .filter((group) => group.members.length > 0);
  const selfPaying = data.members.filter((m) => m.sourceId === null);
  const collecting = isCollecting(scheduleFor(data.cycle.renewsOn), data.today);
  return {
    groups,
    // While bills are out, whoever still has to pay needs to be seen first.
    waiting: collecting ? selfPaying.filter((m) => !m.paid) : [],
    selfPaying: collecting ? selfPaying.filter((m) => m.paid) : selfPaying,
    seats: groups.reduce((sum, g) => sum + g.members.length, 0),
    cents: groups.reduce((sum, g) => sum + g.cents, 0),
  };
}

type Step = Overview["cycle"]["steps"][number];
const USUAL: StepId[] = ["created", "primary", "renewal"];

/** Splits the billing dates into those that always happen and those that follow a failed charge. */
export function splitSchedule(steps: readonly Step[]) {
  return {
    usual: steps.filter((step) => USUAL.includes(step.id)),
    ifUnpaid: steps.filter((step) => !USUAL.includes(step.id)),
  };
}
