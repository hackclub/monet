"use client";
import { Banner, Button } from "@cloudflare/kumo";
import { WarningIcon } from "@phosphor-icons/react";
import { useState } from "react";

import { FilePicker } from "~/components/file-picker";
import { Card, Heading, Nothing, Rows, RowText } from "~/components/page";
import { explain, useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { formatCents } from "~/lib/format";
import { api } from "~/trpc/react";

const text = copy.ledger;
type Picked = { name: string; csv: string };

/** Only for the trial: Monet's month next to the one of the bot that still collects the money. */
export function LedgerCheck() {
  const [payments, setPayments] = useState<Picked | null>(null);
  const [money, setMoney] = useState<Picked | null>(null);
  const change = useChange();
  const check = api.admin.checkLedger.useMutation();
  const files = payments && money && { payments: payments.csv, money: money.csv };
  const mark = api.admin.markTrialPaid.useMutation(
    change(
      ({ count }) => text.marked(count),
      () => files && check.mutate(files),
    ),
  );
  const pick = (save: (file: Picked) => void) => async (file: File) => {
    save({ name: file.name, csv: await file.text() });
    // What was found belongs to the files from before.
    check.reset();
  };
  const found = check.data;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <Card className="grid grid-cols-[minmax(0,1fr)] gap-6 p-4 sm:p-6">
        <div className="grid gap-1">
          <p className="font-medium">{text.title}</p>
          <p className="text-kumo-subtle">{text.description}</p>
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          {(
            [
              [text.payments, text.paymentsHint, payments, setPayments],
              [text.money, text.moneyHint, money, setMoney],
            ] as const
          ).map(([about, hint, file, save]) => (
            <div key={about} className="grid min-w-0 content-start gap-3">
              <div className="grid gap-1">
                <p className="font-medium">{about}</p>
                <p className="text-kumo-subtle">{hint}</p>
              </div>
              <FilePicker label={text.choose} about={about} file={file?.name} onPick={pick(save)} />
            </div>
          ))}
        </div>
        <Button
          variant="primary"
          className="justify-self-start"
          disabled={!files}
          loading={check.isPending}
          onClick={() => files && check.mutate(files)}
        >
          {text.compare}
        </Button>
        {check.error && (
          <Banner
            variant="error"
            icon={<WarningIcon weight="fill" />}
            title={text.refused}
            description={explain(check.error)}
          />
        )}
      </Card>
      {found && (
        <>
          <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
            <Heading>{found.month}</Heading>
            <Card className="grid gap-6 p-4 sm:p-6">
              <dl className="grid gap-4 sm:grid-cols-3">
                {(["monet", "paid", "ledger"] as const).map((which) => (
                  <div key={which} className="flex flex-col-reverse gap-1">
                    <dt className="text-kumo-subtle">{text.totals[which]}</dt>
                    <dd className="font-serif text-2xl tabular-nums">
                      {formatCents(found.totals[which])}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-kumo-line pt-4">
                <div className="grid min-w-0 flex-1 gap-1">
                  <p>{text.agree(found.agreed)}</p>
                  {found.toMark > 0 && <p className="text-kumo-subtle">{text.markDetail}</p>}
                </div>
                {found.toMark > 0 && (
                  <Button loading={mark.isPending} onClick={() => files && mark.mutate(files)}>
                    {text.mark(found.toMark)}
                  </Button>
                )}
              </div>
            </Card>
          </section>
          {found.differences.length === 0 ? (
            <Nothing {...text.noDifferences} />
          ) : (
            <Rows
              title={text.differences}
              items={found.differences.map((item, at) => ({ ...item, at }))}
              itemKey={(item) => String(item.at)}
            >
              {(item) => (
                <>
                  <RowText title={item.who}>
                    <span>{text.kinds[item.kind]}</span>
                    <span>{item.detail}</span>
                  </RowText>
                  {item.cents !== null && (
                    <span className="font-medium tabular-nums">{formatCents(item.cents)}</span>
                  )}
                </>
              )}
            </Rows>
          )}
        </>
      )}
    </div>
  );
}
