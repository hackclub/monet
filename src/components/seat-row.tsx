import { Flag } from "~/components/page";
import { copy } from "~/lib/copy";
import { formatCents } from "~/lib/format";
import type { SeatView } from "~/server/views/seats";

/** The quiet line under a name: the seat, and anything about it that is not normal. */
export function SeatDetail({ seat, renewsOn }: { seat: SeatView; renewsOn: string }) {
  return (
    <>
      {seat.seat && <span>{copy.seat[seat.seat]}</span>}
      {seat.renewalSeat && (
        <span>{copy.seatMenu.switchesTo(copy.seat[seat.renewalSeat], renewsOn)}</span>
      )}
      {seat.upgradeTo && <Flag>{copy.seatMenu.upgrading}</Flag>}
      {seat.status !== "active" && (
        <Flag tone={seat.status === "suspended" ? "danger" : "warning"}>
          {copy.status[seat.status]}
        </Flag>
      )}
    </>
  );
}

/** What is still owed for the next renewal, or why nothing is. */
export function SeatPayment({ seat }: { seat: SeatView }) {
  if (!seat.renews) return null;
  return (
    <span className="shrink-0 text-kumo-subtle tabular-nums">
      {seat.payment === "review"
        ? copy.billStatus.charging
        : seat.payment === "paid"
          ? copy.billStatus.paid
          : formatCents(seat.owedCents)}
    </span>
  );
}
