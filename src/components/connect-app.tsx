"use client";
import { Button, ClipboardText, LayerCard } from "@cloudflare/kumo";

import { Heading, Rows, RowText } from "~/components/page";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import type { Connection } from "~/server/mcp/grants";
import { api } from "~/trpc/react";

const text = copy.mcpPage.connect;

export function ConnectApp({ address, apps }: { address: string; apps: Connection[] }) {
  const change = useChange();
  const disconnect = api.apps.disconnect.useMutation(change(text.disconnected));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10">
      <LayerCard className="grid grid-cols-[minmax(0,1fr)] gap-6 rounded-2xl p-6 shadow-none">
        <div className="grid gap-1.5">
          <Heading>{text.title}</Heading>
          <p className="text-kumo-subtle">{text.description}</p>
        </div>
        <Copyable label={text.address} value={address} note={text.where} />
        <Copyable label={text.command} value={`claude mcp add --transport http monet ${address}`} />
      </LayerCard>
      <Rows title={text.apps} items={apps} itemKey={(app) => app.clientId}>
        {(app) => (
          <>
            <RowText title={app.name ?? copy.apps.unnamed}>
              <span>{app.returnsTo}</span>
              <span>{app.canWrite ? text.canWrite : text.readOnly}</span>
            </RowText>
            <Button
              size="sm"
              variant="ghost"
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate({ clientId: app.clientId })}
            >
              {text.disconnect}
            </Button>
          </>
        )}
      </Rows>
    </div>
  );
}

const Copyable = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
    <h3 className="text-kumo-subtle">{label}</h3>
    <ClipboardText text={value} />
    {note && <p className="text-kumo-subtle">{note}</p>}
  </div>
);
