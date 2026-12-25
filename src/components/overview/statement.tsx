"use client";
import { LayerCard } from "@cloudflare/kumo";

import { copy } from "~/lib/copy";
import { formatCents, formatDay } from "~/lib/format";
import { buildStatement } from "~/lib/statement";
import { SEAT_CENTS } from "~/lib/seats";
import type { Member, Overview } from "~/server/sample/overview";
import { MemberName, PageTitle, RecentBillsTable, RowActions, SeatStatus } from "./parts";

/** Version A. The page reads like a bill: one sentence, then the lines that add up to it. */
export function StatementOverview({ data }: { data: Overview }) {
  const { groups, selfPaying, seats, cents } = buildStatement(data);
  const { cycle, viewer } = data;
  const line = (member: Member, muted = false) => (
    <li
      key={member.id}
      className="grid grid-cols-[minmax(0,1fr)_auto_1.75rem] items-center gap-x-4 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_6rem_11rem_5rem_1.75rem]"
    >
      <MemberName member={member} you={member.id === viewer.id} />
      <span className="hidden sm:block">{copy.seat[member.seat]}</span>
      <span className="order-last col-span-full sm:order-none sm:col-auto">
        <SeatStatus status={member.status} />
      </span>
      <span className={`text-right tabular-nums ${muted ? "text-kumo-subtle" : ""}`}>
        {formatCents(SEAT_CENTS[member.seat])}
      </span>
      <RowActions name={member.name} />
    </li>
  );
  return (
    <div className="grid gap-8">
      <PageTitle />
      <p className="max-w-3xl text-xl font-medium text-balance">
        {copy.statement.due(cents, cycle.chargesOn)}{" "}
        <span className="text-kumo-subtle">
          {copy.statement.covers(seats, groups.length, cycle.renewsOn)}
        </span>
      </p>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="grid min-w-0 gap-8">
          <LayerCard>
            <LayerCard.Secondary className="flex items-center justify-between">
              <h2>{copy.statement.next}</h2>
              <span>{formatDay(cycle.chargesOn)}</span>
            </LayerCard.Secondary>
            <LayerCard.Primary className="gap-0 px-5 py-2">
              {groups.map(({ source, members, cents: subtotal }) => (
                <section key={source.id} className="border-b border-kumo-line py-3">
                  <div className="flex items-baseline justify-between gap-4 pr-11">
                    <h3 className="font-semibold">
                      {source.name}{" "}
                      <span className="font-normal text-kumo-subtle">
                        {copy.sourceRole[source.role]}
                      </span>
                    </h3>
                    <span className="font-medium tabular-nums">{formatCents(subtotal)}</span>
                  </div>
                  <ul>{members.map((m) => line(m))}</ul>
                </section>
              ))}
              <div className="flex items-baseline justify-between py-4 pr-11 font-semibold">
                <span>{copy.statement.total}</span>
                <span className="tabular-nums">{formatCents(cents)}</span>
              </div>
              {selfPaying.length > 0 && (
                <section className="border-t border-kumo-line py-3">
                  <h3 className="text-kumo-subtle">{copy.statement.notOnBill}</h3>
                  <ul>{selfPaying.map((m) => line(m, true))}</ul>
                </section>
              )}
            </LayerCard.Primary>
          </LayerCard>
          <RecentBillsTable bills={data.recentBills} />
        </div>
        <aside className="grid gap-8">
          <section className="grid gap-1">
            <h2 className="text-kumo-subtle">{copy.overview.yourSeat}</h2>
            <p className="text-base font-semibold">{copy.seat[viewer.seat]}</p>
            <p className="text-kumo-subtle">
              {formatCents(SEAT_CENTS[viewer.seat])} {copy.overview.perMonth}
            </p>
          </section>
          <section className="grid gap-3 border-t border-kumo-line pt-6">
            <h2 className="text-kumo-subtle">{copy.statement.schedule}</h2>
            <ol className="grid gap-4">
              {cycle.steps.map((step) => (
                <li key={step.id} className="grid grid-cols-[3.5rem_1fr] gap-x-3">
                  <time dateTime={step.on} className="text-kumo-subtle tabular-nums">
                    {formatDay(step.on)}
                  </time>
                  <div>
                    <p className="font-medium">{copy.steps[step.id].name}</p>
                    <p className="text-kumo-subtle">{copy.steps[step.id].note}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
