"use client";
import { Banner, Button, Input } from "@cloudflare/kumo";
import { CaretRightIcon, WarningIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";

import { Anchor, type AnchorKind } from "~/components/anchor";
import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { Card, Flag, Heading, Page, PageHeader, Rows, RowText } from "~/components/page";
import { SeatMap } from "~/components/seat-map";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { formatCents, parseDollars } from "~/lib/format";
import type { AdminData } from "~/server/views/pages";
import { api } from "~/trpc/react";

const text = copy.adminPage;
const FEW_SEATS = 10;

export function AdminView({ data }: { data: AdminData }) {
  const { seats, queue, money, teams } = data;
  const free = Math.max(0, seats.limit - seats.taken);
  const work: { kind: AnchorKind; name: string; n: number; href: string; detail: string }[] = [
    {
      kind: "seat",
      name: text.tasks,
      n: queue.tasks,
      href: "/admin/queue",
      detail: queue.tasks > 0 ? text.oldest(queue.oldestDays) : "",
    },
    {
      kind: "mismatch",
      name: text.mismatches,
      n: queue.mismatches,
      href: "/admin/queue",
      detail: "",
    },
    { kind: "transfer", name: text.moves, n: queue.moves, href: "/admin/queue", detail: "" },
    { kind: "seat", name: text.links, n: queue.links, href: "/admin/queue", detail: "" },
    { kind: "refund", name: text.refunds, n: queue.refunds, href: "/admin/queue", detail: "" },
    { kind: "mcp", name: text.mcp, n: queue.mcp, href: "/admin/mcp-requests", detail: "" },
  ];
  const waiting = work.filter(({ n }) => n > 0);
  return (
    <Page>
      <PageHeader title={text.title(free)} detail={text.detail(data.renewsOn)} />
      {free <= FEW_SEATS && (
        <Banner
          variant="alert"
          icon={<WarningIcon weight="fill" />}
          title={text.low}
          description={text.lowDetail}
        />
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
        <SeatMap seats={seats} few={free <= FEW_SEATS} />
        <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <Heading>{text.work}</Heading>
          {waiting.length === 0 ? (
            <Card className="px-4 py-5 text-kumo-subtle sm:px-6">{text.clear}</Card>
          ) : (
            <Rows items={waiting} itemKey={(item) => item.name}>
              {(item) => (
                <>
                  <Anchor kind={item.kind} />
                  <RowText
                    title={
                      // The link covers the whole row.
                      <Link href={item.href} className="after:absolute after:inset-0">
                        {item.name}
                      </Link>
                    }
                  >
                    {item.detail}
                  </RowText>
                  <span className="font-medium tabular-nums">{item.n}</span>
                  <CaretRightIcon aria-hidden size={12} className="shrink-0 text-kumo-subtle" />
                </>
              )}
            </Rows>
          )}
        </section>
        <section className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Heading>{text.money(data.renewsOn)}</Heading>
            <EnterInvoice cents={money.invoice} />
          </div>
          <Card render={<dl />} className="divide-y divide-kumo-line px-4 py-2 sm:px-6">
            <Amount name={text.collected}>{formatCents(money.collected)}</Amount>
            <Amount name={text.due}>{formatCents(money.due)}</Amount>
            <Amount name={text.failed}>{formatCents(money.failed)}</Amount>
            <Amount name={text.invoice}>
              {money.invoice === null ? text.noInvoice : formatCents(money.invoice)}
            </Amount>
            {money.invoice !== null && (
              <Amount name={text.gap}>{formatCents(money.collected - money.invoice)}</Amount>
            )}
          </Card>
        </section>
        <Rows title={text.teams} items={teams} itemKey={(team) => team.id} empty={text.noTeams}>
          {(team) => (
            <>
              <RowText title={team.name}>
                <span>{text.team(team.sponsor, team.members)}</span>
                {team.unpaid > 0 && <Flag>{text.unpaid(team.unpaid)}</Flag>}
              </RowText>
              <span className="font-medium tabular-nums">{formatCents(team.cents)}</span>
            </>
          )}
        </Rows>
        <p className="text-kumo-subtle">{text.later}</p>
      </div>
    </Page>
  );
}

function EnterInvoice({ cents }: { cents: number | null }) {
  const [state, setState] = useState({ open: false, count: 0 });
  return (
    <div>
      <Button size="sm" onClick={() => setState(({ count }) => ({ open: true, count: count + 1 }))}>
        {text.enterInvoice.button}
      </Button>
      <InvoiceDialog
        key={state.count}
        open={state.open}
        onClose={() => setState((old) => ({ ...old, open: false }))}
        cents={cents}
      />
    </div>
  );
}

function InvoiceDialog({ cents, ...control }: DialogControl & { cents: number | null }) {
  const [amount, setAmount] = useState(cents === null ? "" : String(cents / 100));
  const typed = amount.trim() !== "";
  const parsed = parseDollars(amount);
  const change = useChange();
  const save = api.admin.setInvoice.useMutation(change(text.enterInvoice.done, control.onClose));
  return (
    <ActionDialog
      {...control}
      title={text.enterInvoice.title}
      description={text.enterInvoice.description}
      submit={text.enterInvoice.submit}
      pending={save.isPending}
      disabled={!typed || parsed === undefined}
      onSubmit={() => parsed !== undefined && save.mutate({ cents: parsed })}
    >
      <Input
        label={text.enterInvoice.amount}
        error={typed && parsed === undefined ? copy.billingPage.capBad : undefined}
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
    </ActionDialog>
  );
}

const Amount = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div className="flex justify-between gap-4 py-3">
    <dt className="text-kumo-subtle">{name}</dt>
    <dd className="font-medium tabular-nums">{children}</dd>
  </div>
);
