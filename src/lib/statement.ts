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
  return {
    groups,
    selfPaying: data.members.filter((m) => m.sourceId === null),
    seats: groups.reduce((sum, g) => sum + g.members.length, 0),
    cents: groups.reduce((sum, g) => sum + g.cents, 0),
  };
}

type Step = Overview["cycle"]["steps"][number];
type UsualStep = Extract<Step, { id: "created" | "primary" | "renewal" }>;
const isUsual = (step: Step): step is UsualStep =>
  step.id === "created" || step.id === "primary" || step.id === "renewal";

/** Splits the billing dates into those that always happen and those that follow a failed charge. */
export function splitSchedule(steps: readonly Step[]) {
  return {
    usual: steps.filter(isUsual),
    ifUnpaid: steps.filter((step): step is Exclude<Step, UsualStep> => !isUsual(step)),
  };
}
