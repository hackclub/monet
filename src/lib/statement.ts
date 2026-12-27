import { isCollecting, scheduleFor, type StepId } from "~/lib/billing/calendar";
import type { OverviewData } from "~/server/views/pages";
import type { CycleView, SeatView } from "~/server/views/seats";

/** Groups the viewer's next bill by the HCB source each seat is charged to. */
export function buildStatement(data: Pick<OverviewData, "seats" | "today" | "cycle" | "viewer">) {
  const me = data.viewer.personId;
  // Someone who will not have a seat after renewal is not on the next bill.
  const mine = data.seats.filter((seat) => seat.payer.id === me && seat.renews);
  const groups = [...Map.groupBy(mine, (seat) => (seat.source ? seat.source.id : ""))]
    .map(([id, members]) => ({
      id,
      label: members[0]!.source ? members[0]!.source.label : null,
      members,
      cents: owed(members),
    }))
    .toSorted((a, b) => b.cents - a.cents);
  const others = data.seats.filter(
    (seat) => seat.payer.id !== me && seat.team.sponsorId === me && seat.renews,
  );
  const collecting = isCollecting(scheduleFor(data.cycle.renewsOn), data.today);
  const unpaid = mine.filter((seat) => seat.owedCents > 0);
  return {
    groups,
    // While bills are out, whoever still has to pay needs to be seen first.
    waiting: collecting ? others.filter((seat) => seat.owedCents > 0) : [],
    selfPaying: collecting ? others.filter((seat) => seat.owedCents === 0) : others,
    collecting,
    seats: unpaid.length,
    sources: new Set(unpaid.flatMap((seat) => (seat.source ? [seat.source.id] : []))).size,
    cents: owed(mine),
    chargesOn: unpaid.map((seat) => seat.chargesOn).toSorted()[0] ?? data.cycle.chargesOn,
    suspendedOn: unpaid.map((seat) => seat.suspendedOn).toSorted()[0] ?? data.cycle.renewsOn,
    own: data.seats.find((seat) => seat.personId === me) ?? null,
  };
}
const owed = (seats: SeatView[]) => seats.reduce((sum, seat) => sum + seat.owedCents, 0);

type Step = CycleView["steps"][number];
const USUAL: StepId[] = ["created", "primary", "renewal"];

/** Splits the billing dates into those that always happen and those that follow a failed charge. */
export function splitSchedule(steps: readonly Step[]) {
  return {
    usual: steps.filter((step) => USUAL.includes(step.id)),
    ifUnpaid: steps.filter((step) => !USUAL.includes(step.id)),
  };
}
