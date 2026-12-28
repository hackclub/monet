"use client";
import { Button, Input, LinkButton, Select, Switch } from "@cloudflare/kumo";
import { useState } from "react";

import { Anchor } from "~/components/anchor";
import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { HcbActions, HcbNotice } from "~/components/hcb-connection";
import { BillRow } from "~/components/overview/parts";
import { Flag, Page, PageHeader, PageTabs, Rows, RowText } from "~/components/page";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { parseDollars } from "~/lib/format";
import type { BillingData } from "~/server/views/pages";
import { api } from "~/trpc/react";

type Source = BillingData["sources"][number];
const text = copy.billingPage;
const rankName = (rank: Source["rank"]) =>
  rank === 1 ? text.rank.first : rank === 2 ? text.rank.backup : text.rank.none;

/** `result` is how connecting HCB went, when someone has just come back from it. */
export function BillingView({ data, result }: { data: BillingData; result: string | null }) {
  const [state, setState] = useState<{ id: string | null; count: number }>({ id: null, count: 0 });
  return (
    <Page>
      <PageHeader
        title={copy.pages.billing.title}
        detail={copy.pages.billing.detail}
        action={<HcbActions hcb={data.hcb} />}
      />
      <HcbNotice hcb={data.hcb} result={result} />
      <PageTabs
        title={text.section}
        start={result ? "sources" : "bills"}
        tabs={[
          {
            value: "bills",
            label: text.tabs.bills,
            content: (
              <Rows items={data.bills} itemKey={(bill) => bill.id} empty={text.noBills}>
                {(bill) => (
                  <>
                    <BillRow bill={bill} />
                    {bill.payLink && (
                      <LinkButton size="sm" href={bill.payLink} external>
                        {text.payByCard}
                      </LinkButton>
                    )}
                  </>
                )}
              </Rows>
            ),
          },
          {
            value: "sources",
            label: text.tabs.sources,
            content: (
              <Rows items={data.sources} itemKey={(s) => s.id} empty={text.noSources[data.hcb]}>
                {(source) => (
                  <>
                    <Anchor kind="organization" />
                    <RowText title={source.label}>
                      <span>{rankName(source.rank)}</span>
                      <span>{text.used(source.chargedCents, source.monthlyCapCents)}</span>
                      {!source.autopay && <Flag>{text.autopayOff}</Flag>}
                    </RowText>
                    <Button
                      size="sm"
                      aria-label={text.editName(source.label)}
                      onClick={() => setState(({ count }) => ({ id: source.id, count: count + 1 }))}
                    >
                      {text.edit}
                    </Button>
                    <SourceDialog
                      key={state.id === source.id ? state.count : 0}
                      open={state.id === source.id}
                      onClose={() => setState((old) => ({ ...old, id: null }))}
                      source={source}
                    />
                  </>
                )}
              </Rows>
            ),
          },
        ]}
      />
    </Page>
  );
}

function SourceDialog({ source, ...control }: DialogControl & { source: Source }) {
  const [rank, setRank] = useState(String(source.rank ?? "none"));
  const [autopay, setAutopay] = useState(source.autopay);
  const [cap, setCap] = useState(
    source.monthlyCapCents === null ? "" : String(source.monthlyCapCents / 100),
  );
  const capCents = cap.trim() === "" ? null : parseDollars(cap);
  const bad = capCents === undefined;
  const change = useChange();
  const save = api.sources.update.useMutation(change(text.done, control.onClose));
  return (
    <ActionDialog
      {...control}
      title={source.label}
      description={rankName(source.rank)}
      submit={text.submit}
      pending={save.isPending}
      disabled={bad}
      onSubmit={() =>
        !bad &&
        save.mutate({
          sourceId: source.id,
          rank: rank === "1" ? 1 : rank === "2" ? 2 : null,
          autopay,
          monthlyCapCents: capCents,
        })
      }
    >
      <Select
        label={text.use}
        value={rank}
        onValueChange={(value) => setRank(value ?? "none")}
        items={{ "1": text.rank.first, "2": text.rank.backup, none: text.rank.none }}
      />
      <Input
        label={text.cap}
        description={text.capHint}
        error={bad ? text.capBad : undefined}
        inputMode="decimal"
        value={cap}
        onChange={(e) => setCap(e.target.value)}
      />
      <Switch label={text.autopay} checked={autopay} onCheckedChange={setAutopay} />
      <p className="-mt-2 text-kumo-subtle">{text.autopayHint}</p>
    </ActionDialog>
  );
}
