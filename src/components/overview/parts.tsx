"use client";
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { ClockIcon, DotsThreeIcon, WarningIcon } from "@phosphor-icons/react";

import { GlideList } from "~/components/glide-list";
import { Reveal } from "~/components/reveal";
import { useNotBuilt } from "~/components/use-not-built";
import { copy } from "~/lib/copy";
import { formatCents, formatDay } from "~/lib/format";
import { SEAT_CENTS } from "~/lib/seats";
import { splitSchedule } from "~/lib/statement";
import type { Member, Overview } from "~/server/sample/overview";

/** A status shows only when something is not normal, so it stands out when it does. */
export function MemberRow({ member, you }: { member: Member; you: boolean }) {
  return (
    <>
      <div className="min-w-0 flex-1">
        <p className="truncate text-kumo-default">
          {member.name}
          {you && <span className="text-kumo-subtle"> ({copy.overview.you})</span>}
        </p>
        <p className="flex flex-wrap items-center gap-x-3 text-kumo-subtle">
          {copy.seat[member.seat]}
          {member.status !== "active" && (
            <span className="flex items-center gap-1.5 text-kumo-warning">
              <span aria-hidden className="size-1.5 rounded-full bg-kumo-warning" />
              {copy.status[member.status]}
            </span>
          )}
        </p>
      </div>
      <RowActions name={member.name} />
      <span className="text-kumo-subtle tabular-nums">{formatCents(SEAT_CENTS[member.seat])}</span>
    </>
  );
}

/** People who still have to pay for their own seat. The icon and wording get firmer over time. */
export function WaitingForPayment({
  members,
  cycle,
  today,
}: {
  members: Member[];
  cycle: Overview["cycle"];
  today: string;
}) {
  const notBuilt = useNotBuilt();
  const graceOn = cycle.steps.find((step) => step.id === "grace")?.on ?? cycle.renewsOn;
  const inGrace = today >= graceOn;
  const Icon = inGrace ? WarningIcon : ClockIcon;
  const detail = (seat: string) => {
    if (inGrace) return copy.statement.suspendedOn(seat, cycle.renewsOn);
    return today < cycle.chargesOn
      ? copy.statement.chargedOn(seat, cycle.chargesOn)
      : copy.statement.tryingAgain(seat, cycle.chargesOn);
  };
  return (
    <section aria-label={copy.statement.waiting} className="enter px-2 [--i:1]">
      <GlideList items={members} itemKey={(m) => m.id}>
        {(member) => (
          <>
            <span
              aria-hidden
              className={`grid size-9 shrink-0 place-items-center rounded-full ${inGrace ? "bg-kumo-danger-tint text-kumo-danger" : "bg-kumo-warning-tint text-kumo-warning"}`}
            >
              <Icon size={18} weight="bold" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{copy.statement.notPaid(member.name)}</p>
              <p className="text-kumo-subtle">{detail(copy.seat[member.seat])}</p>
            </div>
            <Button
              size="sm"
              onClick={notBuilt}
              aria-label={copy.statement.remindName(member.name)}
            >
              {copy.statement.remind}
            </Button>
            <span className="text-kumo-subtle tabular-nums max-sm:hidden">
              {formatCents(SEAT_CENTS[member.seat])}
            </span>
          </>
        )}
      </GlideList>
    </section>
  );
}

/** Hidden until the row is pointed at or focused. Touch screens always show it. */
function RowActions({ name }: { name: string }) {
  const notBuilt = useNotBuilt();
  const { actions } = copy.overview;
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button
            variant="ghost"
            size="sm"
            shape="square"
            icon={<DotsThreeIcon weight="bold" />}
            aria-label={copy.overview.rowActions(name)}
            className="transition-opacity duration-200 group-hover/row:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 [@media(hover:hover)]:not-group-hover/row:not-focus-visible:not-data-popup-open:opacity-0"
          />
        }
      />
      <DropdownMenu.Content>
        <DropdownMenu.Item onClick={notBuilt}>{actions.seat}</DropdownMenu.Item>
        <DropdownMenu.Item onClick={notBuilt}>{actions.payer}</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onClick={notBuilt}>{actions.suspend}</DropdownMenu.Item>
        <DropdownMenu.Item variant="danger" onClick={notBuilt}>
          {actions.remove}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}

export function RecentBills({ bills }: { bills: Overview["recentBills"] }) {
  return (
    <section className="enter grid gap-2 px-2 [--i:4]">
      <h2 className="px-4 font-medium">{copy.overview.recentBills}</h2>
      <GlideList items={bills} itemKey={(b) => b.code}>
        {(bill) => (
          <>
            <div className="min-w-0 flex-1">
              <p className="truncate">
                {copy.overview.bill(copy.billKind[bill.kind], bill.detail)}
              </p>
              <p className="text-kumo-subtle">{copy.overview.paidOn(bill.on)}</p>
            </div>
            <span className="text-kumo-subtle tabular-nums">{formatCents(bill.cents)}</span>
          </>
        )}
      </GlideList>
    </section>
  );
}

/** The dates that always happen. What follows a failed charge is folded away. */
export function Schedule({ cycle, today }: { cycle: Overview["cycle"]; today: string }) {
  const { usual, ifUnpaid } = splitSchedule(cycle.steps);
  const next = usual.find((step) => step.on >= today)?.id;
  return (
    <section className="grid gap-4">
      <h2 className="text-kumo-subtle">{copy.statement.schedule}</h2>
      <ol className="relative grid gap-5">
        <span aria-hidden className="draw absolute top-2 bottom-2 left-[3px] w-px bg-kumo-line" />
        {usual.map((step) => (
          <li key={step.id} className="relative flex items-baseline gap-4">
            <span
              aria-hidden
              className={`size-[7px] shrink-0 -translate-y-px rounded-full ${step.id === next ? "bg-kumo-contrast" : "bg-kumo-fill-hover"}`}
            />
            <span className={`flex-1 ${step.id === next ? "font-medium" : ""}`}>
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
