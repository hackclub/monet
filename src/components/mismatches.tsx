"use client";
import { Button, Checkbox, Empty, Radio, Select } from "@cloudflare/kumo";
import { useState } from "react";

import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { Rows, RowText } from "~/components/page";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import type { QueueData } from "~/server/views/pages";
import { api } from "~/trpc/react";

const text = copy.mismatches;
const seatName = (seat: "standard" | "premium" | null) => (seat ? copy.seat[seat] : text.noSeat);

/** Where Claude's member list and Monet disagree, and people Monet has never heard of. */
export function Mismatches({ data }: { data: QueueData }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [state, setState] = useState({ open: false, count: 0 });
  const change = useChange();
  const fix = api.admin.queueFix.useMutation(change(text.fixed));
  if (!data.listOn) return <Empty {...text.noList} />;
  if (data.mismatches.length + data.unknown.length === 0) return <Empty {...text.none} />;

  // Someone picked earlier may have been put on a team since.
  const emails = data.unknown.map((person) => person.email).filter((email) => picked.has(email));
  const toggle = (email: string, on: boolean) =>
    setPicked((old) => {
      const next = new Set(old);
      if (on) next.add(email);
      else next.delete(email);
      return next;
    });
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10">
      <Rows title={text.different} items={data.mismatches} itemKey={(item) => item.id}>
        {(item) => (
          <>
            <RowText title={item.name}>
              <span>{text.kinds[item.kind](seatName(item.want), seatName(item.has))}</span>
              <span className="truncate">{item.email}</span>
            </RowText>
            {item.kind !== "not_paid" && (
              <Button
                size="sm"
                disabled={fix.isPending}
                aria-label={`${text.fix}: ${item.name}`}
                onClick={() => fix.mutate({ accountId: item.id })}
              >
                {text.fix}
              </Button>
            )}
          </>
        )}
      </Rows>
      {data.unknown.length > 0 && (
        <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <div className="flex flex-wrap items-center justify-between gap-4 pl-6">
            <div className="grid gap-1">
              <h2 className="font-medium">{text.unknown}</h2>
              <p className="text-kumo-subtle">{text.unknownDetail}</p>
            </div>
            <Button
              disabled={emails.length === 0 || data.teams.length === 0}
              onClick={() => setState(({ count }) => ({ open: true, count: count + 1 }))}
            >
              {text.adopt(emails.length)}
            </Button>
          </div>
          <Rows items={data.unknown} itemKey={(person) => person.email}>
            {(person) => (
              <>
                <Checkbox
                  aria-label={text.pick(person.name || person.email)}
                  checked={picked.has(person.email)}
                  onCheckedChange={(on) => toggle(person.email, on)}
                />
                <RowText title={person.name || person.email}>
                  <span>{seatName(person.seat)}</span>
                  {person.name && <span className="truncate">{person.email}</span>}
                </RowText>
              </>
            )}
          </Rows>
        </section>
      )}
      <AdoptDialog
        key={state.count}
        open={state.open}
        onClose={() => setState((old) => ({ ...old, open: false }))}
        emails={emails}
        teams={data.teams}
      />
    </div>
  );
}

function AdoptDialog({
  emails,
  teams,
  ...control
}: DialogControl & { emails: string[]; teams: QueueData["teams"] }) {
  const [teamId, setTeamId] = useState<string | null>(null);
  const [payer, setPayer] = useState<"sponsor" | "member">("sponsor");
  const change = useChange();
  const save = api.admin.adoptMembers.useMutation(
    change(({ count }) => text.adopted(count), control.onClose),
  );
  return (
    <ActionDialog
      {...control}
      title={text.adopt(emails.length)}
      description={text.adoptDetail}
      submit={text.submit}
      pending={save.isPending}
      disabled={!teamId || emails.length === 0}
      onSubmit={() => teamId && save.mutate({ emails, teamId, payer })}
    >
      <Select
        label={copy.add.team}
        placeholder={copy.move.choose}
        value={teamId}
        onValueChange={(value) => setTeamId(value as string | null)}
        items={Object.fromEntries(teams.map((team) => [team.id, team.name]))}
      />
      <Radio.Group
        legend={copy.add.payer}
        value={payer}
        onValueChange={(value) => setPayer(value as "sponsor" | "member")}
      >
        <Radio.Item value="sponsor" label={copy.add.teamPays} />
        <Radio.Item value="member" label={copy.add.theyPay} />
      </Radio.Group>
    </ActionDialog>
  );
}
