"use client";
import { ClipboardText } from "@cloudflare/kumo";

import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import type { SeatView } from "~/server/views/seats";
import { api } from "~/trpc/react";

const text = copy.setupLink;

/** A link the sponsor passes on, so Monet knows whose seat this is. */
export function SetupLinkDialog({ seat, ...control }: DialogControl & { seat: SeatView }) {
  const change = useChange();
  const { onError } = change("");
  const make = api.setup.makeLink.useMutation({ onError });
  const link = make.data && `${window.location.origin}${make.data.path}`;
  return (
    <ActionDialog
      {...control}
      title={text.title(seat.name)}
      description={text.description}
      submit={link ? text.done : text.submit}
      pending={make.isPending}
      onSubmit={() => (link ? control.onClose() : make.mutate({ accountId: seat.id }))}
    >
      {link && <ClipboardText text={link} />}
    </ActionDialog>
  );
}
