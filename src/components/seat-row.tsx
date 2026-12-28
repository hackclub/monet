import { Flag } from "~/components/page";
import { copy } from "~/lib/copy";
import { formatCents } from "~/lib/format";
import type { BillView, SeatView } from "~/server/views/seats";

/** People who had a seat before Monet. Nobody has said what they use it for. */
export const needsPurpose = (seat: SeatView) =>
  !seat.purpose && seat.personId !== seat.team.sponsorId && seat.status !== "removed";

/** The quiet line under a name: the seat, and anything about it that is not normal. */
export function SeatDetail({ seat, renewsOn }: { seat: SeatView; renewsOn: string }) {
  return (
    <>
      {seat.seat && <span>{copy.seat[seat.seat]}</span>}
      {seat.renewalSeat && (
        <span>{copy.seatMenu.switchesTo(copy.seat[seat.renewalSeat], renewsOn)}</span>
      )}
      {seat.paidUntil && <span>{copy.seatMenu.paidUntil(seat.paidUntil)}</span>}
      {seat.donation === "active" && <span>{copy.seatMenu.donation.active}</span>}
      {seat.donation === "waiting" && <Flag>{copy.seatMenu.donation.waiting}</Flag>}
      {seat.openPlan && <Flag>{copy.seatMenu.openPlan(seat.openPlan)}</Flag>}
      {seat.upgradeTo && <Flag>{copy.seatMenu.upgrading}</Flag>}
      {needsPurpose(seat) && <Flag>{copy.seatMenu.noPurpose}</Flag>}
      {!seat.linked && seat.payer.id === seat.personId && seat.status !== "removed" && (
        <Flag>{copy.seatMenu.notLinked}</Flag>
      )}
      {seat.status !== "active" && (
        <Flag tone={seat.status === "suspended" ? "danger" : "warning"}>
          {copy.status[seat.status]}
        </Flag>
      )}
    </>
  );
}

/** Whether a bill is paid, or what is in the way. */
export const BillStatus = ({ bill }: { bill: Pick<BillView, "status" | "hold"> }) => (
  <Flag tone={bill.status === "paid" ? "success" : "warning"}>
    {bill.hold ? copy.hold[bill.hold] : copy.billStatus[bill.status]}
  </Flag>
);

/** What is still owed for the next renewal, or why nothing is. */
export function SeatPayment({ seat }: { seat: SeatView }) {
  if (!seat.renews) return null;
  if (seat.payment === "paid") return <Flag tone="success">{copy.billStatus.paid}</Flag>;
  return (
    <span
      className={`shrink-0 tabular-nums ${seat.payment === "due" ? "font-medium" : "text-kumo-subtle"}`}
    >
      {seat.payment === "review" ? copy.billStatus.charging : formatCents(seat.owedCents)}
    </span>
  );
}
