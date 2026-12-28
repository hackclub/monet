"use client";
import { Button, LayerDialog } from "@cloudflare/kumo";
import { useState } from "react";

import { Flag } from "~/components/page";
import { canChoosePlan } from "~/components/plan-dialog";
import { holdsSeat, useSeatDialogs } from "~/components/seat-menu";
import { SeatDetail } from "~/components/seat-row";
import { copy } from "~/lib/copy";
import { formatCents } from "~/lib/format";
import type { SeatView } from "~/server/views/seats";
import { api, type RouterOutputs } from "~/trpc/react";

const text = copy.profile;
type Profile = RouterOutputs["members"]["profile"];

/** Someone's name in a row. Its click area covers the row, so the whole row opens their profile. */
export function MemberName({ seat, children }: { seat: SeatView; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const profile = api.members.profile.useQuery(
    { accountId: seat.id },
    { enabled: open, retry: false },
  );
  const close = () => setOpen(false);
  return (
    <>
      <button
        type="button"
        aria-label={text.open(seat.name)}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-kumo-focus focus-visible:after:ring-inset"
      >
        {children ?? seat.name}
      </button>
      <LayerDialog.Root open={open} onOpenChange={setOpen}>
        <LayerDialog.Content closeLabel={copy.dialog.close}>
          <LayerDialog.Title>{profile.data?.seat.name ?? seat.name}</LayerDialog.Title>
          <LayerDialog.Description>{seat.email}</LayerDialog.Description>
          <LayerDialog.Body>
            {profile.data ? (
              <Details profile={profile.data} onRemoved={close} />
            ) : (
              // As tall as the usual profile, so the dialog does not jump when it arrives.
              <div className="min-h-80" aria-busy={!profile.isError}>
                {profile.isError && <p className="text-kumo-subtle">{text.failed}</p>}
              </div>
            )}
          </LayerDialog.Body>
        </LayerDialog.Content>
      </LayerDialog.Root>
    </>
  );
}

function Details({ profile, onRemoved }: { profile: Profile; onRemoved: () => void }) {
  const { seat, options, bills, me, operator, manage, changeSeat } = profile;
  const { prices } = options;
  const { show, dialogs } = useSeatDialogs({
    seat,
    options,
    operator,
    asks: changeSeat === "ask",
    onRemoved,
  });
  const isSponsor = seat.personId === seat.team.sponsorId;
  // The other lines say these already.
  const rest = {
    ...seat,
    seat: null,
    linked: true,
    purpose: seat.purpose ?? copy.seatMenu.noPurpose,
  };
  const plan = seat.donation
    ? copy.plan.donation
    : seat.paidUntil
      ? copy.seatMenu.paidUntil(seat.paidUntil)
      : copy.plan.eachMonth;
  return (
    <>
      <dl className="divide-y divide-kumo-line">
        {manage && !seat.linked && (
          <Line label={text.name} action={text.change} onAction={show("name")}>
            {seat.name}
          </Line>
        )}
        <Line
          label={text.seat}
          action={holdsSeat(seat) && changeSeat !== "deny" && text.change}
          onAction={show("seat")}
        >
          {seat.seat && text.price(copy.seat[seat.seat], prices.monthly[seat.seat])}
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-kumo-subtle">
            <SeatDetail seat={rest} renewsOn={prices.renewsOn} />
          </span>
        </Line>
        <Line label={text.payer} action={manage && text.change} onAction={show("payer")}>
          {seat.payer.name}
          {seat.source && (
            <span className="block text-kumo-subtle">{text.from(seat.source.label)}</span>
          )}
        </Line>
        {canChoosePlan(seat, me) && (
          <Line label={text.plan} action={text.change} onAction={show("plan")}>
            {plan}
          </Line>
        )}
        {!isSponsor && (
          <Line
            label={text.purpose}
            action={manage && (seat.purpose ? text.change : text.add)}
            onAction={show("purpose")}
          >
            <span className="wrap-anywhere whitespace-pre-line">
              {seat.purpose ?? <span className="text-kumo-subtle">{copy.seatMenu.noPurpose}</span>}
            </span>
          </Line>
        )}
        <Line label={text.team} action={manage && text.move} onAction={show("move")}>
          {seat.team.name}
          {!isSponsor && (
            <span className="block text-kumo-subtle">{text.sponsoredBy(seat.team.sponsor)}</span>
          )}
        </Line>
        {manage && (
          <Line label={text.monet} action={!seat.linked && text.link} onAction={show("link")}>
            {seat.linked ? text.linked : copy.seatMenu.notLinked}
          </Line>
        )}
        {bills.length > 0 && (
          <Line label={text.bills}>
            <ul className="grid gap-2">
              {bills.map((bill) => (
                <li key={bill.id} className="flex justify-between gap-4">
                  <span>
                    {copy.billKind[bill.kind]}
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-kumo-subtle">
                      <span className="tabular-nums">{copy.billingPage.sent(bill.on)}</span>
                      <span>{bill.code}</span>
                      {bill.status !== "paid" && (
                        <Flag>
                          {bill.hold ? copy.hold[bill.hold] : copy.billStatus[bill.status]}
                        </Flag>
                      )}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">{formatCents(bill.cents)}</span>
                </li>
              ))}
            </ul>
          </Line>
        )}
      </dl>
      {manage && (
        <div className="mt-2 flex justify-end gap-2 border-t border-kumo-line pt-4">
          {seat.status !== "suspended" && (
            <Button size="sm" variant="ghost" onClick={show("suspend")}>
              {copy.seatMenu.suspend}
            </Button>
          )}
          <Button size="sm" variant="secondary-destructive" onClick={show("remove")}>
            {copy.seatMenu.remove}
          </Button>
        </div>
      )}
      {dialogs}
    </>
  );
}

/** One thing about them, with its own way to change it. */
function Line({
  label,
  action,
  onAction,
  children,
}: {
  label: string;
  action?: string | false;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-4 py-2 max-sm:flex-wrap max-sm:gap-y-0">
      <dt className="w-24 shrink-0 py-1 text-kumo-subtle max-sm:w-full max-sm:pb-0">{label}</dt>
      <dd className="min-w-0 flex-1 py-1">{children}</dd>
      {action && (
        <dd className="-mr-3">
          <Button size="sm" variant="ghost" onClick={onAction} aria-label={`${action}: ${label}`}>
            {action}
          </Button>
        </dd>
      )}
    </div>
  );
}
