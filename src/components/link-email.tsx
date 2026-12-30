"use client";
import { Button, Input, Radio, Select } from "@cloudflare/kumo";
import { useState } from "react";

import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { Anchor } from "~/components/anchor";
import { Card, Rows, RowText } from "~/components/page";
import { Answer } from "~/components/transfers";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import type { LinkView, OverviewData } from "~/server/views/pages";
import { api } from "~/trpc/react";

const text = copy.link;

/** For someone whose Claude seat is on another email than their Hack Club account. */
export function LinkEmail({ asked }: { asked: OverviewData["asked"] }) {
  const [state, setState] = useState({ open: false, count: 0 });
  const waiting = asked?.status === "waiting";
  return (
    <Card className="flex flex-wrap items-center gap-4 px-4 py-5 sm:px-6">
      <Anchor kind={waiting ? "waiting" : "seat"} />
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-medium">{waiting ? text.waiting : text.title}</p>
        <p className="wrap-break-word text-kumo-subtle">
          {waiting
            ? text.waitingDetail(asked.email)
            : asked?.status === "declined"
              ? text.declinedDetail(asked.email)
              : text.detail}
        </p>
      </div>
      <Button onClick={() => setState(({ count }) => ({ open: true, count: count + 1 }))}>
        {waiting ? text.change : text.button}
      </Button>
      <LinkDialog
        key={state.count}
        open={state.open}
        onClose={() => setState((old) => ({ ...old, open: false }))}
      />
    </Card>
  );
}

function LinkDialog(control: DialogControl) {
  const [email, setEmail] = useState("");
  const change = useChange();
  const ask = api.setup.requestLink.useMutation(change(text.sent, control.onClose));
  return (
    <ActionDialog
      {...control}
      title={text.form.title}
      description={text.form.description}
      submit={text.form.submit}
      pending={ask.isPending}
      disabled={!email.trim()}
      onSubmit={() => ask.mutate({ email: email.trim() })}
    >
      <Input
        label={copy.add.email}
        description={text.form.hint}
        type="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
    </ActionDialog>
  );
}

type Teams = { id: string; name: string }[];

/** People waiting for someone to confirm that a Claude email is theirs. */
export function LinkRequests({
  title,
  links,
  teams = [],
  empty,
}: {
  title?: string;
  links: LinkView[];
  /** Only admins see seats that are on no team, and pick one. */
  teams?: Teams;
  empty?: { title: string; description: string };
}) {
  const [picking, setPicking] = useState<{ link: LinkView | null; open: boolean; count: number }>({
    link: null,
    open: false,
    count: 0,
  });
  const change = useChange();
  const answer = api.setup.answerLink.useMutation(change(({ status }) => copy.answer[status]));
  return (
    <>
      <Rows title={title} items={links} itemKey={(link) => link.id} empty={empty}>
        {(link) => (
          <>
            <RowText title={link.name}>
              <span className="basis-full wrap-break-word">
                {text.emails(link.login, link.email)}
              </span>
              <span className="basis-full">
                {text.states[link.state](link.holder ?? "", link.team ?? "")}
              </span>
            </RowText>
            {link.mine ? (
              <span className="text-kumo-subtle">{text.yours}</span>
            ) : (
              <Answer
                name={link.name}
                canAccept={link.state === "ready" || link.state === "no_team"}
                pending={answer.isPending && answer.variables.requestId === link.id}
                onAnswer={(accept) =>
                  accept && link.state === "no_team"
                    ? setPicking(({ count }) => ({ link, open: true, count: count + 1 }))
                    : answer.mutate({ requestId: link.id, accept })
                }
              />
            )}
          </>
        )}
      </Rows>
      {picking.link && (
        <PickTeam
          key={picking.count}
          link={picking.link}
          teams={teams}
          open={picking.open}
          onClose={() => setPicking((old) => ({ ...old, open: false }))}
        />
      )}
    </>
  );
}

function PickTeam({ link, teams, ...control }: DialogControl & { link: LinkView; teams: Teams }) {
  const [teamId, setTeamId] = useState<string | null>(link.canSponsor ? "own" : null);
  const [payer, setPayer] = useState<"sponsor" | "member">("sponsor");
  const change = useChange();
  const save = api.setup.answerLink.useMutation(change(copy.answer.accepted, control.onClose));
  return (
    <ActionDialog
      {...control}
      title={text.pick.title(link.name)}
      description={text.pick.description}
      submit={copy.answer.accept}
      pending={save.isPending}
      disabled={!teamId}
      onSubmit={() => teamId && save.mutate({ requestId: link.id, accept: true, teamId, payer })}
    >
      <Select
        label={copy.add.team}
        placeholder={copy.move.choose}
        value={teamId}
        onValueChange={(value) => setTeamId(value as string | null)}
        items={{
          ...(link.canSponsor && { own: text.pick.own }),
          ...Object.fromEntries(teams.map((team) => [team.id, team.name])),
        }}
      />
      {teamId !== "own" && (
        <Radio.Group
          legend={copy.add.payer}
          value={payer}
          onValueChange={(value) => setPayer(value as "sponsor" | "member")}
        >
          <Radio.Item value="sponsor" label={copy.add.teamPays} />
          <Radio.Item value="member" label={copy.add.theyPay} />
        </Radio.Group>
      )}
    </ActionDialog>
  );
}
