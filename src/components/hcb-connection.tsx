"use client";
import { Banner, Button, Radio } from "@cloudflare/kumo";
import { WarningIcon } from "@phosphor-icons/react";
import { useState } from "react";

import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { explain, useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import type { BillingData } from "~/server/views/pages";
import { api } from "~/trpc/react";

const text = copy.hcb;
/** A full page load, because it leaves for HCB. A link would be fetched ahead of time. */
const connect = () => window.location.assign("/api/hcb/connect");

/** Why nothing can be charged, or why connecting did not work. */
export function HcbNotice({ hcb, result }: { hcb: BillingData["hcb"]; result: string | null }) {
  const problem =
    hcb === "broken"
      ? text.broken
      : hcb === "none" && result === "denied"
        ? text.denied
        : result === "failed"
          ? text.failed
          : null;
  if (!problem) return null;
  return <Banner variant="alert" icon={<WarningIcon weight="fill" />} {...problem} />;
}

export function HcbActions({ hcb }: { hcb: BillingData["hcb"] }) {
  const [state, setState] = useState<{ which: "add" | "leave" | null; count: number }>({
    which: null,
    count: 0,
  });
  const show = (which: "add" | "leave") => () =>
    setState(({ count }) => ({ which, count: count + 1 }));
  const control = (which: "add" | "leave") => ({
    open: state.which === which,
    onClose: () => setState((old) => ({ ...old, which: null })),
  });
  if (hcb !== "connected")
    return (
      <Button variant="primary" onClick={connect}>
        {hcb === "broken" ? text.reconnect : text.connect}
      </Button>
    );
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="ghost" onClick={show("leave")}>
        {text.disconnect.submit}
      </Button>
      <Button variant="primary" onClick={show("add")}>
        {text.add.button}
      </Button>
      <AddOrganization key={`add${state.count}`} {...control("add")} />
      <Disconnect {...control("leave")} />
    </div>
  );
}

function AddOrganization(control: DialogControl) {
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const choices = api.hcb.organizations.useQuery(undefined, { enabled: control.open, gcTime: 0 });
  const change = useChange();
  const add = api.hcb.addSource.useMutation(
    change(({ label }) => text.add.done(label), control.onClose),
  );
  return (
    <ActionDialog
      {...control}
      title={text.add.title}
      description={text.add.description}
      submit={text.add.submit}
      pending={add.isPending}
      disabled={!organizationId}
      onSubmit={() => organizationId && add.mutate({ organizationId })}
    >
      {choices.error ? (
        <p role="alert" className="text-kumo-danger">
          {explain(choices.error)}
        </p>
      ) : !choices.data ? (
        <p className="text-kumo-subtle">{copy.loading}</p>
      ) : choices.data.length === 0 ? (
        <p className="text-kumo-subtle">{text.add.none}</p>
      ) : (
        <Radio.Group
          legend={text.add.legend}
          appearance="card"
          value={organizationId ?? ""}
          onValueChange={(value) => setOrganizationId(value as string)}
        >
          {choices.data.map((org) => (
            <Radio.Item key={org.id} value={org.id} label={org.name} />
          ))}
        </Radio.Group>
      )}
    </ActionDialog>
  );
}

function Disconnect(control: DialogControl) {
  const change = useChange();
  const leave = api.hcb.disconnect.useMutation(change(text.disconnect.done, control.onClose));
  return (
    <ActionDialog
      {...control}
      title={text.disconnect.title}
      description={text.disconnect.description}
      submit={text.disconnect.submit}
      danger
      pending={leave.isPending}
      onSubmit={() => leave.mutate()}
    />
  );
}
