"use client";
import { Button } from "@cloudflare/kumo";

import { Rows, RowText } from "~/components/page";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import type { MoveView } from "~/server/views/pages";
import { api } from "~/trpc/react";

/** Moves between teams that somebody still has to accept. */
export function Transfers({
  moves,
  empty,
}: {
  moves: MoveView[];
  empty: { title: string; description: string };
}) {
  const change = useChange();
  const answer = api.members.answerMove.useMutation(
    change(({ status }) => (status === "done" ? copy.answer.accepted : copy.answer.declined)),
  );
  return (
    <Rows items={moves} itemKey={(move) => move.id} empty={empty}>
      {(move) => (
        <>
          <RowText title={move.name}>
            <span>{copy.transfer.route(move.from, move.to)}</span>
            <span>{copy.transfer.waitingOn(move.waitingOn)}</span>
          </RowText>
          <Answer
            name={move.name}
            canAccept={move.canAccept}
            pending={answer.isPending && answer.variables.moveId === move.id}
            onAnswer={(accept) => answer.mutate({ moveId: move.id, accept })}
          />
        </>
      )}
    </Rows>
  );
}

export function Answer({
  name,
  canAccept = true,
  pending,
  onAnswer,
}: {
  name: string;
  canAccept?: boolean;
  pending: boolean;
  onAnswer: (accept: boolean) => void;
}) {
  return (
    <div className="flex shrink-0 gap-2">
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        aria-label={`${copy.answer.decline}: ${name}`}
        onClick={() => onAnswer(false)}
      >
        {copy.answer.decline}
      </Button>
      {canAccept && (
        <Button
          size="sm"
          disabled={pending}
          aria-label={`${copy.answer.accept}: ${name}`}
          onClick={() => onAnswer(true)}
        >
          {copy.answer.accept}
        </Button>
      )}
    </div>
  );
}
