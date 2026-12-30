"use client";
import { Banner, Button } from "@cloudflare/kumo";
import { WarningIcon } from "@phosphor-icons/react";

import { Anchor, type AnchorKind } from "~/components/anchor";
import { ImportList } from "~/components/import-list";
import { ImportTeams } from "~/components/import-teams";
import { LedgerCheck } from "~/components/ledger-check";
import { LinkRequests } from "~/components/link-email";
import { Mismatches } from "~/components/mismatches";
import { Flag, Page, PageHeader, PageTabs, Rows, RowText } from "~/components/page";
import { Transfers } from "~/components/transfers";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { formatCents } from "~/lib/format";
import type { QueueData } from "~/server/views/pages";
import { api } from "~/trpc/react";

const text = copy.queuePage;
const seatName = (seat: "standard" | "premium" | null) => seat && copy.seat[seat];

const TASKS: Record<string, AnchorKind> = {
  invite: "new_seat",
  change_seat: "upgrade",
  suspend: "leaving",
  remove: "leaving",
};

export function QueueView({ data }: { data: QueueData }) {
  const change = useChange();
  const early = api.admin.openTaskEarly.useMutation(change(text.startedEarly));
  const done = api.admin.completeTask.useMutation(change(text.marked));
  const approve = api.admin.approveRefund.useMutation(
    change(({ status }) => (status === "sent" ? text.refundedByHand : text.approved)),
  );
  const closeDonation = api.admin.closeDonation.useMutation(change(text.donations.closed));
  return (
    <Page>
      <PageHeader
        title={copy.pages.queue.title}
        detail={text.detail(data.listOn, data.toCheck)}
        action={
          <div className="flex flex-wrap gap-2">
            <ImportTeams />
            <ImportList />
          </div>
        }
      />
      <Banner
        variant="alert"
        icon={<WarningIcon weight="fill" />}
        title={copy.trial.warning}
        description={copy.trial.warningDetail}
      />
      <PageTabs
        title={text.section}
        tabs={[
          {
            value: "seats",
            label: text.tabs.seats,
            count: data.tasks.length,
            content: (
              <div className="grid gap-8">
                <Rows items={data.tasks} itemKey={(task) => task.id} empty={text.none}>
                  {(task) => (
                    <>
                      <Anchor kind={TASKS[task.action] ?? "seat"} />
                      <RowText title={task.name}>
                        <span>
                          {text.task[task.action]!(seatName(task.to), seatName(task.from))}
                        </span>
                        <span className="truncate">{task.email}</span>
                        {task.reopened && <Flag tone="danger">{text.reopened}</Flag>}
                        {task.purpose && <span className="basis-full">{task.purpose}</span>}
                      </RowText>
                      <span className="shrink-0 text-kumo-subtle tabular-nums">
                        {task.days > 1 ? <Flag>{text.age(task.days)}</Flag> : text.age(task.days)}
                      </span>
                      <Button
                        size="sm"
                        disabled={done.isPending}
                        aria-label={`${text.done}: ${task.name}`}
                        onClick={() => done.mutate({ taskId: task.id, toSeat: task.to })}
                      >
                        {text.done}
                      </Button>
                    </>
                  )}
                </Rows>
                <Rows title={text.notPaid} items={data.unpaid} itemKey={(bill) => bill.id}>
                  {(bill) => (
                    <>
                      <Anchor kind={bill.kind} />
                      <RowText title={bill.name}>
                        <span>
                          {copy.billKind[bill.kind]}, {copy.seat[bill.seat]}
                        </span>
                        <span>
                          {bill.code},{" "}
                          <span className="tabular-nums">{formatCents(bill.cents)}</span>
                        </span>
                      </RowText>
                      <Button
                        size="sm"
                        disabled={early.isPending}
                        aria-label={`${text.startEarly}: ${bill.name}`}
                        onClick={() => early.mutate({ billId: bill.id })}
                      >
                        {text.startEarly}
                      </Button>
                    </>
                  )}
                </Rows>
              </div>
            ),
          },
          {
            value: "mismatches",
            label: text.tabs.mismatches,
            count: data.mismatches.length + data.unknown.length,
            content: <Mismatches data={data} />,
          },
          {
            value: "links",
            label: text.tabs.links,
            count: data.links.length,
            content: <LinkRequests links={data.links} teams={data.teams} empty={text.noLinks} />,
          },
          { value: "ledger", label: copy.ledger.tab, content: <LedgerCheck /> },
          {
            value: "transfers",
            label: text.tabs.transfers,
            count: data.moves.length,
            content: <Transfers moves={data.moves} empty={text.noTransfers} />,
          },
          {
            value: "refunds",
            label: text.tabs.refunds,
            count: data.refunds.length + data.donations.length,
            content: (
              <div className="grid gap-8">
                <Rows
                  items={data.refunds}
                  itemKey={(r) => r.id}
                  empty={data.donations.length > 0 ? undefined : text.noRefunds}
                >
                  {(refund) => (
                    <>
                      <Anchor kind="refund" />
                      <RowText title={text.refund(refund.to, refund.code)}>
                        <span>{text.reasons[refund.reason]}</span>
                        {refund.byHand && <span>{text.byHand}</span>}
                        {refund.refused && <Flag tone="danger">{text.refused}</Flag>}
                      </RowText>
                      <span className="font-medium tabular-nums">{formatCents(refund.cents)}</span>
                      {refund.mine ? (
                        <span className="text-kumo-subtle">{text.yours}</span>
                      ) : (
                        <Button
                          size="sm"
                          disabled={approve.isPending}
                          aria-label={`${refund.byHand ? text.markRefunded : text.approve}: ${refund.code}`}
                          onClick={() => approve.mutate({ refundId: refund.id })}
                        >
                          {refund.byHand ? text.markRefunded : text.approve}
                        </Button>
                      )}
                    </>
                  )}
                </Rows>
                <Rows title={text.donations.title} items={data.donations} itemKey={(d) => d.id}>
                  {(donation) => (
                    <>
                      <Anchor kind="refund" />
                      <RowText title={text.donations.name}>
                        <span>{text.donations.detail(donation.on)}</span>
                        <span>{donation.code}</span>
                      </RowText>
                      <span className="font-medium tabular-nums">
                        {formatCents(donation.cents)}
                      </span>
                      <Button
                        size="sm"
                        disabled={closeDonation.isPending}
                        aria-label={`${text.donations.close}: ${donation.code}`}
                        onClick={() => closeDonation.mutate({ hcbDonationId: donation.id })}
                      >
                        {text.donations.close}
                      </Button>
                    </>
                  )}
                </Rows>
              </div>
            ),
          },
        ]}
      />
    </Page>
  );
}
