"use client";
import { Badge, LayerCard, Meter, Table, Text } from "@cloudflare/kumo";

import { copy } from "~/lib/copy";
import { daysBetween, formatCents, formatDay } from "~/lib/format";
import { buildStatement } from "~/lib/statement";
import { SEAT_CENTS } from "~/lib/seats";
import type { Overview } from "~/server/sample/overview";
import { MemberName, PageTitle, RowActions, SeatStatus } from "./parts";

/** Version B. A dashboard led by where the billing cycle is, with the whole team in one table. */
export function TimelineOverview({ data }: { data: Overview }) {
  const { seats, cents } = buildStatement(data);
  const { cycle, viewer, members, sources, recentBills, today } = data;
  const t = copy.timeline;
  const days = daysBetween(today, cycle.renewsOn);
  const queued = members.filter((m) => m.status === "queued").length;
  const stats = [
    {
      label: t.stats.bill,
      value: formatCents(cents),
      note: t.stats.billNote(seats, cycle.chargesOn),
    },
    { label: t.stats.renews, value: formatDay(cycle.renewsOn), note: t.renewsIn(days) },
    {
      label: t.stats.seat,
      value: copy.seat[viewer.seat],
      note: `${formatCents(SEAT_CENTS[viewer.seat])} ${copy.overview.perMonth}`,
    },
    {
      label: t.stats.team,
      value: t.stats.teamValue(members.length),
      note: t.stats.teamNote(queued),
    },
  ];
  const steps = [
    { id: "today", on: today, name: copy.overview.today, note: "", isToday: true },
    ...cycle.steps.map((s) => ({ ...s, ...copy.steps[s.id], isToday: false })),
  ];
  return (
    <div className="grid gap-8">
      <PageTitle />
      <LayerCard>
        <LayerCard.Secondary>
          <h2>{t.title}</h2>
        </LayerCard.Secondary>
        <LayerCard.Primary className="gap-0 p-0">
          <dl className="grid grid-cols-2 gap-px bg-kumo-line lg:grid-cols-4">
            {stats.map((stat) => (
              <div key={stat.label} className="grid content-start gap-1 bg-kumo-base px-5 py-4">
                <dt className="text-kumo-subtle">{stat.label}</dt>
                <dd className="text-xl font-semibold tabular-nums">{stat.value}</dd>
                <dd className="text-kumo-subtle">{stat.note}</dd>
              </div>
            ))}
          </dl>
          <ol className="grid border-t border-kumo-line px-5 py-5 xl:grid-cols-8">
            {steps.map((step, i) => (
              <li
                key={step.id}
                className="relative grid content-start gap-1 pb-5 pl-6 last:pb-0 xl:pt-6 xl:pr-4 xl:pb-0 xl:pl-0"
              >
                {i < steps.length - 1 && (
                  <span
                    aria-hidden
                    className="absolute top-2.5 bottom-[-10px] left-[4.5px] w-px bg-kumo-line xl:top-[4.5px] xl:right-0 xl:bottom-auto xl:left-0 xl:h-px xl:w-auto"
                  />
                )}
                <span
                  aria-hidden
                  className={`absolute top-1.5 left-0 size-2.5 rounded-full ring-4 ring-kumo-base xl:top-0 ${step.isToday ? "bg-kumo-brand" : "bg-kumo-fill"}`}
                />
                <time dateTime={step.on} className="text-kumo-subtle tabular-nums">
                  {formatDay(step.on)}
                </time>
                <p className="font-medium">{step.name}</p>
                {step.note && <p className="text-kumo-subtle">{step.note}</p>}
              </li>
            ))}
          </ol>
        </LayerCard.Primary>
      </LayerCard>
      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_280px]">
        <section className="grid min-w-0 gap-3">
          <Text as="h2" variant="heading">
            {copy.overview.team}
          </Text>
          <LayerCard className="relative overflow-x-auto p-0">
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.Head>{copy.table.member}</Table.Head>
                  <Table.Head>{copy.table.seat}</Table.Head>
                  <Table.Head>{copy.table.status}</Table.Head>
                  <Table.Head>{copy.table.paidFrom}</Table.Head>
                  <Table.Head>{copy.table.usage}</Table.Head>
                  <Table.Head className="text-right">{copy.table.monthly}</Table.Head>
                  <Table.Head>
                    <span className="sr-only">{copy.table.actions}</span>
                  </Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {members.map((m) => (
                  <Table.Row key={m.id}>
                    <Table.Cell>
                      <MemberName member={m} you={m.id === viewer.id} />
                    </Table.Cell>
                    <Table.Cell>{copy.seat[m.seat]}</Table.Cell>
                    <Table.Cell className="whitespace-nowrap">
                      <SeatStatus status={m.status} />
                    </Table.Cell>
                    <Table.Cell>
                      {sources.find((s) => s.id === m.sourceId)?.name ?? copy.overview.themselves}
                    </Table.Cell>
                    <Table.Cell className="min-w-32">
                      <div className="flex items-center gap-2 tabular-nums">
                        <Meter
                          label={`${copy.table.usage}, ${m.name}`}
                          value={m.usagePercent}
                          showValue={false}
                          className="w-16 [&>*:first-child]:sr-only"
                        />
                        {m.usagePercent}%
                      </div>
                    </Table.Cell>
                    <Table.Cell className="text-right tabular-nums">
                      {formatCents(SEAT_CENTS[m.seat])}
                    </Table.Cell>
                    <Table.Cell className="text-right">
                      <RowActions name={m.name} />
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </LayerCard>
        </section>
        <aside className="grid gap-8 md:grid-cols-2 xl:grid-cols-1">
          <section className="grid content-start gap-3">
            <Text as="h2" variant="heading">
              {copy.overview.sources}
            </Text>
            <ul className="divide-y divide-kumo-line border-y border-kumo-line">
              {sources.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="font-medium">{s.name}</span>
                  <Badge variant="secondary">{copy.sourceRole[s.role]}</Badge>
                </li>
              ))}
            </ul>
          </section>
          <section className="grid content-start gap-3">
            <Text as="h2" variant="heading">
              {copy.overview.recentBills}
            </Text>
            <ul className="divide-y divide-kumo-line border-y border-kumo-line">
              {recentBills.map((b) => (
                <li key={b.code} className="flex justify-between gap-3 py-2.5">
                  <div>
                    <p className="font-medium">{copy.billKind[b.kind]}</p>
                    <p className="text-kumo-subtle">
                      {formatDay(b.on)}, {b.detail}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular-nums">{formatCents(b.cents)}</p>
                    <p className="text-kumo-subtle">{copy.billStatus[b.status]}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
