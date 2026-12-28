"use client";
import { Button, LayerDialog } from "@cloudflare/kumo";
import {
  CalendarBlankIcon,
  CaretRightIcon,
  ChatTextIcon,
  LinkIcon,
  UsersIcon,
  WalletIcon,
  type Icon as IconType,
} from "@phosphor-icons/react";
import { useState } from "react";

import { Avatar } from "~/components/avatar";
import { canChoosePlan } from "~/components/plan-dialog";
import { holdsSeat, useSeatDialogs } from "~/components/seat-menu";
import { BillStatus, SeatDetail } from "~/components/seat-row";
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
  const name = profile.data?.seat.name ?? seat.name;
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
          <LayerDialog.Title>
            <Avatar name={name} className="mb-3 size-12 bg-kumo-fill text-base" />
            <span className="font-serif text-2xl font-normal">{name}</span>
          </LayerDialog.Title>
          <LayerDialog.Description>{seat.email}</LayerDialog.Description>
          <LayerDialog.Body>
            {profile.data ? (
              <Details profile={profile.data} onRemoved={close} />
            ) : (
              // As tall as the usual profile, so the dialog does not jump when it arrives.
              <div className="min-h-96" aria-busy={!profile.isError}>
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
  // The rest of the profile says these already.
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
  const canEdit = holdsSeat(seat) && changeSeat !== "deny";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-kumo-tint p-4">
        <div className="grid gap-1">
          <p className="text-kumo-subtle">{seat.seat ? copy.seat[seat.seat] : text.seat}</p>
          {seat.seat ? (
            <p className="font-serif text-2xl tabular-nums">
              {formatCents(prices.monthly[seat.seat])}
              <span className="ml-2 font-sans text-base text-kumo-subtle">{text.aMonth}</span>
            </p>
          ) : (
            <p className="font-serif text-2xl">{text.noSeat}</p>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-kumo-subtle empty:hidden">
            <SeatDetail seat={rest} renewsOn={prices.renewsOn} />
          </div>
        </div>
        {canEdit && <Button onClick={show("seat")}>{copy.seatMenu.seat}</Button>}
      </div>

      <ul className="-mx-2 grid grid-cols-[minmax(0,1fr)] gap-1">
        <Item icon={WalletIcon} label={text.payer} onOpen={manage && show("payer")}>
          {seat.payer.name}
          {seat.source && <span className="text-kumo-subtle"> {text.from(seat.source.label)}</span>}
        </Item>
        {canChoosePlan(seat, me) && (
          <Item icon={CalendarBlankIcon} label={text.plan} onOpen={show("plan")}>
            {plan}
          </Item>
        )}
        <Item icon={UsersIcon} label={text.team} onOpen={manage && show("move")}>
          {seat.team.name}
          {!isSponsor && (
            <span className="text-kumo-subtle">{text.sponsoredBy(seat.team.sponsor)}</span>
          )}
        </Item>
        {!isSponsor && (
          <Item icon={ChatTextIcon} label={text.purpose} onOpen={manage && show("purpose")}>
            {seat.purpose ?? <span className="text-kumo-subtle">{copy.seatMenu.noPurpose}</span>}
          </Item>
        )}
        {manage && !seat.linked && (
          <Item icon={LinkIcon} label={copy.seatMenu.notLinked} onOpen={show("link")}>
            {text.link}
          </Item>
        )}
      </ul>

      {bills.length > 0 && (
        <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <h3 className="font-semibold">{text.bills}</h3>
          <ul className="grid gap-3">
            {bills.map((bill) => (
              <li key={bill.id} className="flex items-center gap-4">
                <div className="min-w-0 flex-1">
                  <p>{copy.billKind[bill.kind]}</p>
                  <p className="flex flex-wrap gap-x-3 text-kumo-subtle">
                    <span className="tabular-nums">{copy.billingPage.sent(bill.on)}</span>
                    <span>{bill.code}</span>
                  </p>
                </div>
                <BillStatus bill={bill} />
                <span className="min-w-16 text-right font-medium tabular-nums">
                  {formatCents(bill.cents)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {manage && (
        <div className="flex flex-wrap items-center gap-2 border-t border-kumo-line pt-4">
          {!seat.linked && (
            <Button size="sm" variant="ghost" className="-ml-3" onClick={show("name")}>
              {text.rename}
            </Button>
          )}
          <span className="flex-1" />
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
    </div>
  );
}

/** One thing about them. The whole line opens the dialog that changes it. */
function Item({
  icon: Icon,
  label,
  onOpen,
  children,
}: {
  icon: IconType;
  label: string;
  onOpen?: (() => void) | false;
  children: React.ReactNode;
}) {
  const inside = (
    <>
      <Icon aria-hidden size={20} className="mt-0.5 shrink-0 self-start text-kumo-subtle" />
      <span className="grid min-w-0 flex-1">
        <span className="text-sm text-kumo-subtle">{label} </span>
        <span className="wrap-anywhere whitespace-pre-line">{children}</span>
      </span>
    </>
  );
  const line = "flex w-full items-center gap-3 rounded-lg p-2 text-left";
  return (
    <li>
      {onOpen ? (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={onOpen}
          className={`group/item cursor-pointer transition-colors outline-none hover:bg-kumo-tint focus-visible:ring-2 focus-visible:ring-kumo-focus ${line}`}
        >
          {inside}
          <CaretRightIcon
            aria-hidden
            className="shrink-0 text-kumo-subtle transition-transform group-hover/item:translate-x-0.5 motion-reduce:transition-none"
          />
        </button>
      ) : (
        <div className={line}>{inside}</div>
      )}
    </li>
  );
}
