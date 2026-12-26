"use client";
import { Button, Input, InputArea, Radio, Select, Switch } from "@cloudflare/kumo";
import { PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";

import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import type { Seat } from "~/lib/seats";
import type { PriceView } from "~/server/views/seats";
import { api } from "~/trpc/react";

type Props = {
  prices: PriceView;
  /** Only operators choose a team. Everyone else adds to their own. */
  teams?: { id: string; name: string }[];
};

export function AddMember(props: Props) {
  // Counting the openings gives each one an empty form, and still lets the dialog animate closed.
  const [state, setState] = useState({ open: false, count: 0 });
  return (
    <>
      <Button
        variant="primary"
        icon={PlusIcon}
        onClick={() => setState(({ count }) => ({ open: true, count: count + 1 }))}
      >
        {copy.overview.addMember}
      </Button>
      <AddMemberDialog
        key={state.count}
        {...props}
        open={state.open}
        onClose={() => setState((old) => ({ ...old, open: false }))}
      />
    </>
  );
}

function AddMemberDialog({ prices, teams, open, onClose }: Props & DialogControl) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [seat, setSeat] = useState<Seat>("standard");
  const [payer, setPayer] = useState<"sponsor" | "member">("sponsor");
  const [self, setSelf] = useState(false);
  const [teamId, setTeamId] = useState<string | null>(null);
  const change = useChange();
  const add = api.members.add.useMutation(
    change(({ code, cents }) => copy.add.done(code, cents), onClose),
  );
  const cost = (kind: Seat) =>
    copy.add.today(prices.today[kind], prices.monthly[kind], prices.renewsOn);
  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      title={copy.add.title}
      description={copy.add.description}
      submit={copy.add.submit}
      pending={add.isPending}
      disabled={!email || (!self && !purpose.trim()) || (teams && !teamId)}
      onSubmit={() =>
        add.mutate({
          email,
          name: name || undefined,
          purpose: self ? undefined : purpose,
          seat,
          payer: self ? "sponsor" : payer,
          self,
          teamId: teamId ?? undefined,
        })
      }
    >
      {teams ? (
        <Select
          label={copy.add.team}
          placeholder={copy.move.choose}
          value={teamId}
          onValueChange={(value) => setTeamId(value as string | null)}
          items={Object.fromEntries(teams.map((team) => [team.id, team.name]))}
        />
      ) : (
        <Switch label={copy.add.self} checked={self} onCheckedChange={setSelf} />
      )}
      {!self && (
        <Input label={copy.add.name} value={name} onChange={(e) => setName(e.target.value)} />
      )}
      <Input
        label={copy.add.email}
        description={copy.add.emailHint}
        type="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      {!self && (
        <InputArea
          label={copy.add.purpose}
          description={copy.add.purposeHint}
          required
          maxLength={500}
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
        />
      )}
      <Radio.Group
        legend={copy.add.seat}
        appearance="card"
        value={seat}
        onValueChange={(value) => setSeat(value as Seat)}
      >
        <Radio.Item value="standard" label={copy.seat.standard} description={cost("standard")} />
        <Radio.Item value="premium" label={copy.seat.premium} description={cost("premium")} />
      </Radio.Group>
      {!self && (
        <Radio.Group
          legend={copy.add.payer}
          value={payer}
          onValueChange={(value) => setPayer(value as "sponsor" | "member")}
        >
          <Radio.Item value="sponsor" label={teams ? copy.add.teamPays : copy.add.sponsorPays} />
          <Radio.Item value="member" label={copy.add.theyPay} />
        </Radio.Group>
      )}
    </ActionDialog>
  );
}
