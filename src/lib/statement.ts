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
