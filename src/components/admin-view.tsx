"use client";
import { Banner, Button, Input, Meter } from "@cloudflare/kumo";
import { WarningIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";

import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { Flag, Page, PageHeader, Rows, RowText } from "~/components/page";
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
  const work = [
    {
      name: text.tasks,
      n: queue.tasks,
      href: "/admin/queue",
      detail: queue.tasks > 0 ? text.oldest(queue.oldestDays) : "",
    },
    { name: text.mismatches, n: queue.mismatches, href: "/admin/queue", detail: "" },
    { name: text.moves, n: queue.moves, href: "/admin/queue", detail: "" },
    { name: text.refunds, n: queue.refunds, href: "/admin/queue", detail: "" },
    { name: text.mcp, n: queue.mcp, href: "/admin/mcp-requests", detail: "" },
  ].filter(({ n }) => n > 0);
  return (
    <Page>
      <PageHeader title={text.title(free)} detail={text.covers(seats.taken, seats.limit)} />
      {free <= FEW_SEATS && (
        <Banner
          variant="alert"
          icon={<WarningIcon weight="fill" />}
          title={text.low}
          description={text.lowDetail}
        />
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-12 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-16">
        <div className="enter grid min-w-0 gap-12 [--i:1]">
          <section className="grid gap-3">
            <h2 className="px-6 font-medium">{text.work}</h2>
            {work.length === 0 ? (
              <p className="px-6 text-kumo-subtle">{text.clear}</p>
            ) : (
              <Rows items={work} itemKey={(item) => item.name}>
                {(item) => (
                  <>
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
                  </>
                )}
              </Rows>
            )}
          </section>
          <Rows title={text.teams} items={teams} itemKey={(team) => team.id} empty={text.noTeams}>
            {(team) => (
              <>
                <RowText title={team.name}>
                  <span>{text.team(team.sponsor, team.members)}</span>
                  {team.unpaid > 0 && <Flag>{text.unpaid(team.unpaid)}</Flag>}
                </RowText>
                <span className="text-kumo-subtle tabular-nums">{formatCents(team.cents)}</span>
              </>
            )}
          </Rows>
        </div>
        <aside className="enter grid gap-10 [--i:2]">
          <section className="grid gap-3">
            <Meter
              label={text.meter}
              value={seats.taken}
              max={seats.limit}
              customValue={text.of(seats.taken, seats.limit)}
            />
            <p className="text-kumo-subtle">
              {text.split(seats.standard, seats.premium, seats.waiting)}
            </p>
          </section>
          <section className="grid gap-4">
            <h2 className="text-kumo-subtle">{text.money(data.renewsOn)}</h2>
            <dl className="grid gap-3">
              <Amount name={text.collected}>{formatCents(money.collected)}</Amount>
              <Amount name={text.due}>{formatCents(money.due)}</Amount>
              <Amount name={text.failed}>{formatCents(money.failed)}</Amount>
              <Amount name={text.invoice}>
                {money.invoice === null ? text.noInvoice : formatCents(money.invoice)}
              </Amount>
              {money.invoice !== null && (
                <Amount name={text.gap}>{formatCents(money.collected - money.invoice)}</Amount>
              )}
            </dl>
            <EnterInvoice cents={money.invoice} />
          </section>
          <p className="text-kumo-subtle">{text.later}</p>
        </aside>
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
  <div className="flex justify-between gap-4">
    <dt>{name}</dt>
    <dd className="text-kumo-subtle tabular-nums">{children}</dd>
  </div>
);
