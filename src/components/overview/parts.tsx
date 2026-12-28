"use client";
import { Button, LinkButton } from "@cloudflare/kumo";
import { ClockIcon, WarningIcon } from "@phosphor-icons/react";
import { useState } from "react";

import { GlideList } from "~/components/glide-list";
import { MemberName } from "~/components/member-profile";
import { Flag, Heading, RowText } from "~/components/page";
import { Reveal } from "~/components/reveal";
import { canChoosePlan, PlanDialog } from "~/components/plan-dialog";
import { ChangeSeatDialog } from "~/components/seat-menu";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { formatCents, formatDay } from "~/lib/format";
import { splitSchedule } from "~/lib/statement";
import type { BillView, CycleView, PriceView, SeatView } from "~/server/views/seats";
import { api } from "~/trpc/react";

/** People who still have to pay for their own seat. The icon and wording get firmer over time. */
export function WaitingForPayment({ seats, today }: { seats: SeatView[]; today: string }) {
  const change = useChange();
  const remind = api.members.remind.useMutation(change(copy.statement.reminded));
  const detail = (seat: SeatView) => {
    const kind = copy.seat[seat.seat ?? "standard"];
    if (today >= seat.graceOn) return copy.statement.suspendedOn(kind, seat.suspendedOn);
    return today < seat.chargesOn
      ? copy.statement.chargedOn(kind, seat.chargesOn)
      : copy.statement.tryingAgain(kind, seat.chargesOn);
  };
  return (
    <section aria-label={copy.statement.waiting}>
      <GlideList bleed items={seats} itemKey={(seat) => seat.id}>
        {(seat) => {
          const inGrace = today >= seat.graceOn;
          const Icon = inGrace ? WarningIcon : ClockIcon;
          return (
            <>
              <span
                aria-hidden
                className={`grid size-9 shrink-0 place-items-center rounded-full ${inGrace ? "bg-kumo-danger-tint text-kumo-danger" : "bg-kumo-warning-tint text-kumo-warning"}`}
              >
                <Icon size={18} weight="bold" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  <MemberName seat={seat}>{copy.statement.notPaid(seat.name)}</MemberName>
                </p>
                <p className="text-kumo-subtle">{detail(seat)}</p>
              </div>
              <Button
                size="sm"
                className="relative z-10"
                loading={remind.isPending && remind.variables.accountId === seat.id}
                onClick={() => remind.mutate({ accountId: seat.id })}
                aria-label={copy.statement.remindName(seat.name)}
              >
                {copy.statement.remind}
              </Button>
              <span className="text-kumo-subtle tabular-nums max-sm:hidden">
                {formatCents(seat.owedCents)}
              </span>
            </>
          );
        }}
      </GlideList>
    </section>
  );
}

export function YourSeat({
  seat,
  prices,
  asks,
  me,
}: {
  seat: SeatView;
  prices: PriceView;
  me: string;
  asks: boolean;
}) {
  const [state, setState] = useState<{ which: "seat" | "plan" | null; count: number }>({
    which: null,
    count: 0,
  });
  const show = (which: "seat" | "plan") => () =>
    setState(({ count }) => ({ which, count: count + 1 }));
  const onClose = () => setState((old) => ({ ...old, which: null }));
  const kind = seat.seat;
  return (
    <section className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
      <div className="grid gap-1">
        <Heading>{copy.overview.yourSeat}</Heading>
        {kind && (
          <p>
            <span className="font-medium">{copy.seat[kind]}</span>
            <span className="text-kumo-subtle">
              , {formatCents(prices.monthly[kind])} {copy.overview.perMonth}
            </span>
          </p>
        )}
        {seat.renewalSeat && (
          <p className="text-kumo-subtle">
            {copy.seatMenu.switchesTo(copy.seat[seat.renewalSeat], prices.renewsOn)}
          </p>
        )}
        {seat.status !== "active" && <Flag>{copy.status[seat.status]}</Flag>}
        {seat.upgradeTo && <Flag>{copy.seatMenu.upgrading}</Flag>}
        {seat.paidUntil && (
          <p className="text-kumo-subtle">{copy.seatMenu.paidUntil(seat.paidUntil)}</p>
        )}
        {seat.donation === "active" && (
          <p className="text-kumo-subtle">{copy.seatMenu.donation.active}</p>
        )}
        {seat.donation === "waiting" && <Flag>{copy.seatMenu.donation.waiting}</Flag>}
        {seat.openPlan && <Flag>{copy.seatMenu.openPlan(seat.openPlan)}</Flag>}
      </div>
      {seat.renews && (
        <div className="flex flex-wrap gap-2">
          {seat.donationLink && (
            <LinkButton size="sm" variant="primary" href={seat.donationLink} external>
              {copy.seatMenu.donation.start}
            </LinkButton>
          )}
          <Button size="sm" onClick={show("seat")}>
            {copy.seatMenu.seat}
          </Button>
          {canChoosePlan(seat, me) && (
            <Button size="sm" onClick={show("plan")}>
              {copy.seatMenu.plan}
            </Button>
          )}
        </div>
      )}
      <PlanDialog
        key={`plan${state.count}`}
        open={state.which === "plan"}
        onClose={onClose}
        seat={seat}
        prices={prices}
      />
      <ChangeSeatDialog
        key={`seat${state.count}`}
        open={state.which === "seat"}
        onClose={onClose}
        seat={seat}
        prices={prices}
        asks={asks}
      />
    </section>
  );
}

export function RecentBills({ bills }: { bills: BillView[] }) {
  if (bills.length === 0) return null;
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <Heading>{copy.overview.recentBills}</Heading>
      <GlideList bleed items={bills} itemKey={(bill) => bill.id}>
        {(bill) => <BillRow bill={bill} />}
      </GlideList>
    </section>
  );
}

export function BillRow({ bill }: { bill: BillView }) {
  return (
    <>
      <RowText title={copy.overview.bill(copy.billKind[bill.kind], bill.name)}>
        <span>{copy.billingPage.sent(bill.code, bill.on)}</span>
        {bill.status !== "paid" && (
          <Flag>{bill.hold ? copy.hold[bill.hold] : copy.billStatus[bill.status]}</Flag>
        )}
      </RowText>
      <span className="text-kumo-subtle tabular-nums">{formatCents(bill.cents)}</span>
    </>
  );
}

/** The dates that always happen. What follows a failed charge is folded away. */
export function Schedule({ cycle, today }: { cycle: CycleView; today: string }) {
  const { usual, ifUnpaid } = splitSchedule(cycle.steps);
  const next = usual.find((step) => step.on >= today)?.id;
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Heading>{copy.statement.schedule}</Heading>
      <ol className="relative grid auto-cols-fr grid-flow-col">
        <span aria-hidden className="absolute inset-x-0 top-[3px] h-px bg-kumo-line" />
        {usual.map((step) => (
          <li key={step.id} className="relative grid gap-0.5 pr-4">
            <span
              aria-hidden
              className={`mb-2 size-[7px] rounded-full ${step.id === next ? "bg-kumo-contrast" : "bg-kumo-interact"}`}
            />
            <span className={step.id === next ? "font-medium" : ""}>
              {copy.steps[step.id].name}
            </span>
            <time dateTime={step.on} className="text-kumo-subtle tabular-nums">
              {formatDay(step.on)}
            </time>
          </li>
        ))}
      </ol>
      <div className="-mx-4 text-kumo-subtle">
        <Reveal label={copy.statement.ifUnpaid}>
          <ol className="grid gap-4 px-4 pt-1 pb-3">
            {ifUnpaid.map((step) => (
              <li key={step.id}>
                <p className="flex justify-between gap-4 text-kumo-default">
                  {copy.steps[step.id].name}
                  <time dateTime={step.on} className="text-kumo-subtle tabular-nums">
                    {formatDay(step.on)}
                  </time>
                </p>
                <p>{copy.steps[step.id].note}</p>
              </li>
            ))}
          </ol>
        </Reveal>
      </div>
    </section>
  );
}
