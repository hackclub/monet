"use client";
import { Button, DropdownMenu, Input, InputArea, Radio, Select } from "@cloudflare/kumo";
import { DotsThreeIcon } from "@phosphor-icons/react";
import { useState } from "react";

import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { canChoosePlan, PlanDialog } from "~/components/plan-dialog";
import { SetupLinkDialog } from "~/components/setup-link";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import type { Seat } from "~/lib/seats";
import type { Choices } from "~/server/views/pages";
import type { PriceView, SeatView } from "~/server/views/seats";
import { api } from "~/trpc/react";

type Which = "link" | "purpose" | "seat" | "plan" | "payer" | "move" | "suspend" | "remove";
type Props = { seat: SeatView; options: Choices; me: string; operator?: boolean };

/** Everything a sponsor or operator can do with one seat. */
export function SeatMenu({ seat, options, me, operator = false }: Props) {
  // The count gives each opening a fresh form, and still lets the dialog animate closed.
  const [state, setState] = useState<{ which: Which | null; count: number }>({
    which: null,
    count: 0,
  });
  const show = (which: Which) => () => setState(({ count }) => ({ which, count: count + 1 }));
  const control = (which: Which) => ({
    key: `${which}${state.count}`,
    open: state.which === which,
    onClose: () => setState((old) => ({ ...old, which: null })),
  });
  const holdsSeat = ["active", "invited", "queued"].includes(seat.status);
  const { key: seatKey, ...seatDialog } = control("seat");
  const { key: purposeKey, ...purposeDialog } = control("purpose");
  const { key: linkKey, ...linkDialog } = control("link");
  const { key: planKey, ...planDialog } = control("plan");
  const { key: payerKey, ...payerDialog } = control("payer");
  const { key: moveKey, ...moveDialog } = control("move");
  const { key: suspendKey, ...suspendDialog } = control("suspend");
  const { key: removeKey, ...removeDialog } = control("remove");
  return (
    <>
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={
            <Button
              variant="ghost"
              size="sm"
              shape="square"
              icon={<DotsThreeIcon weight="bold" />}
              aria-label={copy.seatMenu.label(seat.name)}
              // Hidden until the row is pointed at or focused. Touch screens always show it.
              className="transition-opacity duration-200 group-hover/row:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100 [@media(hover:hover)]:not-group-hover/row:not-focus-visible:not-data-popup-open:opacity-0"
            />
          }
        />
        <DropdownMenu.Content>
          {holdsSeat && (
            <DropdownMenu.Item onClick={show("seat")}>{copy.seatMenu.seat}</DropdownMenu.Item>
          )}
          {canChoosePlan(seat, me) && (
            <DropdownMenu.Item onClick={show("plan")}>{copy.seatMenu.plan}</DropdownMenu.Item>
          )}
          {seat.personId !== seat.team.sponsorId && (
            <DropdownMenu.Item onClick={show("purpose")}>
              {seat.purpose ? copy.seatMenu.purpose : copy.seatMenu.addPurpose}
            </DropdownMenu.Item>
          )}
          {!seat.linked && seat.status !== "removed" && (
            <DropdownMenu.Item onClick={show("link")}>{copy.setupLink.menu}</DropdownMenu.Item>
          )}
          <DropdownMenu.Item onClick={show("payer")}>{copy.seatMenu.payer}</DropdownMenu.Item>
          <DropdownMenu.Item onClick={show("move")}>{copy.seatMenu.move}</DropdownMenu.Item>
          <DropdownMenu.Separator />
          {seat.status !== "suspended" && (
            <DropdownMenu.Item onClick={show("suspend")}>{copy.seatMenu.suspend}</DropdownMenu.Item>
          )}
          <DropdownMenu.Item variant="danger" onClick={show("remove")}>
            {copy.seatMenu.remove}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu>
      <ChangeSeatDialog key={seatKey} {...seatDialog} seat={seat} prices={options.prices} />
      <PurposeDialog key={purposeKey} {...purposeDialog} seat={seat} />
      <SetupLinkDialog key={linkKey} {...linkDialog} seat={seat} />
      <PlanDialog key={planKey} {...planDialog} seat={seat} prices={options.prices} />
      <PayerDialog key={payerKey} {...payerDialog} seat={seat} options={options} />
      <MoveDialog key={moveKey} {...moveDialog} seat={seat} options={options} operator={operator} />
      <SuspendDialog key={suspendKey} {...suspendDialog} seat={seat} />
      <RemoveDialog key={removeKey} {...removeDialog} seat={seat} />
    </>
  );
}

/** Also used for someone's own seat, where a sponsor who pays may have to be asked. */
export function ChangeSeatDialog({
  seat,
  prices,
  asks = false,
  ...control
}: DialogControl & { seat: SeatView; prices: PriceView; asks?: boolean }) {
  const now = seat.renewalSeat ?? seat.upgradeTo ?? seat.seat ?? "standard";
  const [wanted, setWanted] = useState<Seat>(now);
  const change = useChange();
  const save = api.members.changeSeat.useMutation(
    change(({ status }) => copy.changeSeat.done[status], control.onClose),
  );
  const detail = (option: Seat) => {
    if (option === seat.seat) return copy.changeSeat.current;
    return option === "premium"
      ? copy.changeSeat.upgrade(prices.today.upgrade)
      : copy.changeSeat.downgrade(prices.renewsOn);
  };
  return (
    <ActionDialog
      {...control}
      title={copy.changeSeat.title(seat.name)}
      description={asks ? copy.changeSeat.ask : copy.changeSeat.description}
      submit={copy.changeSeat.submit}
      pending={save.isPending}
      disabled={wanted === now}
      onSubmit={() => save.mutate({ accountId: seat.id, seat: wanted })}
    >
      <Radio.Group
        legend={copy.add.seat}
        appearance="card"
        value={wanted}
        onValueChange={(value) => setWanted(value as Seat)}
      >
        {(["standard", "premium"] as const).map((option) => (
          <Radio.Item
            key={option}
            value={option}
            label={copy.seat[option]}
            description={detail(option)}
          />
        ))}
      </Radio.Group>
    </ActionDialog>
  );
}

function PurposeDialog({ seat, ...control }: DialogControl & { seat: SeatView }) {
  const [purpose, setPurpose] = useState(seat.purpose ?? "");
  const change = useChange();
  const save = api.members.setPurpose.useMutation(change(copy.purpose.done, control.onClose));
  return (
    <ActionDialog
      {...control}
      title={copy.purpose.title(seat.name)}
      description={copy.add.purposeHint}
      submit={copy.purpose.submit}
      pending={save.isPending}
      disabled={!purpose.trim() || purpose.trim() === seat.purpose}
      onSubmit={() => save.mutate({ accountId: seat.id, purpose })}
    >
      <InputArea
        label={copy.add.purpose}
        required
        maxLength={500}
        value={purpose}
        onChange={(e) => setPurpose(e.target.value)}
      />
    </ActionDialog>
  );
}

const USUAL = "usual";
function PayerDialog({
  seat,
  options,
  ...control
}: DialogControl & { seat: SeatView; options: Choices }) {
  const { sponsorId, sponsor } = seat.team;
  // Someone who sponsors their own seat is both, so there is nothing to choose.
  const isSponsor = seat.personId === sponsorId;
  const payerNow = seat.payer.id === sponsorId ? "sponsor" : "member";
  const sourceNow = seat.source && seat.source.override ? seat.source.id : USUAL;
  const [payer, setPayer] = useState<"sponsor" | "member">(payerNow);
  const [sourceId, setSourceId] = useState(sourceNow);
  const change = useChange();
  const save = api.members.setPayer.useMutation(change(copy.payer.done, control.onClose));
  const payerId = payer === "sponsor" ? sponsorId : seat.personId;
  const sources = options.sources.filter((source) => source.personId === payerId);
  return (
    <ActionDialog
      {...control}
      title={copy.payer.title(seat.name)}
      description={copy.payer.description}
      submit={copy.payer.submit}
      pending={save.isPending}
      // A member can have picked a source this page may not show, so saving nothing must not clear it.
      disabled={payer === payerNow && sourceId === sourceNow}
      onSubmit={() =>
        save.mutate({
          accountId: seat.id,
          payer,
          sourceId: sourceId === USUAL ? undefined : sourceId,
        })
      }
    >
      {!isSponsor && (
        <Radio.Group
          legend={copy.add.payer}
          value={payer}
          onValueChange={(value) => {
            setPayer(value as "sponsor" | "member");
            setSourceId(USUAL);
          }}
        >
          <Radio.Item value="sponsor" label={copy.payer.sponsor(sponsor)} />
          <Radio.Item value="member" label={copy.payer.member(seat.name)} />
        </Radio.Group>
      )}
      {sources.length > 0 && (
        <Select
          label={copy.payer.source}
          value={sourceId}
          onValueChange={(value) => setSourceId((value as string | null) ?? USUAL)}
          items={{
            [USUAL]: copy.payer.usual,
            ...Object.fromEntries(sources.map((source) => [source.id, source.label])),
          }}
        />
      )}
    </ActionDialog>
  );
}

function MoveDialog({
  seat,
  options,
  operator,
  ...control
}: DialogControl & { seat: SeatView; options: Choices; operator: boolean }) {
  const [toTeamId, setToTeamId] = useState<string | null>(null);
  const change = useChange();
  const save = api.members.move.useMutation(
    change(({ status }) => copy.move.done[status], control.onClose),
  );
  const teams = options.teams.filter((team) => team.id !== seat.team.id);
  return (
    <ActionDialog
      {...control}
      title={copy.move.title(seat.name)}
      description={operator ? copy.move.descriptionNow : copy.move.description}
      submit={copy.move.submit}
      pending={save.isPending}
      disabled={!toTeamId}
      onSubmit={() => toTeamId && save.mutate({ accountId: seat.id, toTeamId })}
    >
      <Select
        label={copy.move.team}
        placeholder={copy.move.choose}
        value={toTeamId}
        onValueChange={(value) => setToTeamId(value as string | null)}
        items={Object.fromEntries(teams.map((team) => [team.id, team.name]))}
      />
    </ActionDialog>
  );
}

function SuspendDialog({ seat, ...control }: DialogControl & { seat: SeatView }) {
  const change = useChange();
  const save = api.members.end.useMutation(change(copy.suspend.done, control.onClose));
  return (
    <ActionDialog
      {...control}
      title={copy.suspend.title(seat.name)}
      description={copy.suspend.description}
      submit={copy.suspend.submit}
      danger
      pending={save.isPending}
      onSubmit={() => save.mutate({ accountId: seat.id, how: "suspend" })}
    />
  );
}

function RemoveDialog({ seat, ...control }: DialogControl & { seat: SeatView }) {
  const [typed, setTyped] = useState("");
  const change = useChange();
  const save = api.members.end.useMutation(change(copy.remove.done, control.onClose));
  return (
    <ActionDialog
      {...control}
      title={copy.remove.title(seat.name)}
      description={copy.remove.description}
      submit={copy.remove.submit}
      danger
      pending={save.isPending}
      disabled={typed.trim() !== seat.name.trim()}
      onSubmit={() => save.mutate({ accountId: seat.id, how: "remove" })}
    >
      <Input
        label={copy.remove.confirm(seat.name)}
        value={typed}
        autoComplete="off"
        onChange={(e) => setTyped(e.target.value)}
      />
    </ActionDialog>
  );
}
