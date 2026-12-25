"use client";
import { Button, LayerCard } from "@cloudflare/kumo";
import { PlusIcon } from "@phosphor-icons/react";

import { GlideList } from "~/components/glide-list";
import { Reveal } from "~/components/reveal";
import { useNotBuilt } from "~/components/use-not-built";
import { copy } from "~/lib/copy";
import { formatCents } from "~/lib/format";
import { SEAT_CENTS } from "~/lib/seats";
import { buildStatement } from "~/lib/statement";
import type { Member, Overview } from "~/server/sample/overview";
import { MemberRow, RecentBills, Schedule, WaitingForPayment } from "./parts";

/** Longer teams start folded, so the total is always in view. */
const OPEN_UP_TO = 5;

/** One sentence says what is due. Everything under it is the detail, opened when wanted. */
export function StatementOverview({ data }: { data: Overview }) {
  const notBuilt = useNotBuilt();
  const { groups, waiting, selfPaying, seats, cents } = buildStatement(data);
  const { cycle, viewer } = data;
  const people = (members: Member[]) => (
    <GlideList items={members} itemKey={(m) => m.id}>
      {(m) => <MemberRow member={m} you={m.id === viewer.id} />}
    </GlideList>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-12">
      <header className="enter flex flex-wrap items-start justify-between gap-x-8 gap-y-6">
        <div className="grid gap-2">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">
            {copy.statement.due(cents, cycle.chargesOn)}
          </h1>
          <p className="text-kumo-subtle">
            {copy.statement.covers(seats, groups.length, cycle.renewsOn)}
          </p>
        </div>
        <Button variant="primary" icon={PlusIcon} onClick={notBuilt}>
          {copy.overview.addMember}
        </Button>
      </header>
      {waiting.length > 0 && (
        <WaitingForPayment members={waiting} cycle={cycle} today={data.today} />
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-12 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-16">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-12">
          <section aria-label={copy.statement.next} className="enter [--i:2]">
            <LayerCard className="p-2">
              {groups.map(({ source, members, cents: subtotal }) => (
                <Reveal
                  key={source.id}
                  defaultOpen={members.length <= OPEN_UP_TO}
                  label={<span className="font-medium">{source.name}</span>}
                  aside={<span className="font-medium tabular-nums">{formatCents(subtotal)}</span>}
                >
                  <div className="pb-4">{people(members)}</div>
                </Reveal>
              ))}
              <div className="mx-4 flex items-baseline justify-between border-t border-kumo-line py-5">
                <span className="font-medium">{copy.statement.total}</span>
                <span className="text-xl font-semibold tabular-nums">{formatCents(cents)}</span>
              </div>
            </LayerCard>
            {selfPaying.length > 0 && (
              <div className="mt-2 px-2 text-kumo-subtle">
                <Reveal
                  label={
                    selfPaying.every((m) => m.paid)
                      ? copy.statement.alreadyPaid(selfPaying.length)
                      : copy.statement.notOnBill(selfPaying.length)
                  }
                >
                  {people(selfPaying)}
                </Reveal>
              </div>
            )}
          </section>
          <RecentBills bills={data.recentBills} />
        </div>
        <aside className="enter grid gap-10 [--i:3]">
          <section className="grid gap-1">
            <h2 className="text-kumo-subtle">{copy.overview.yourSeat}</h2>
            <p>
              <span className="font-medium">{copy.seat[viewer.seat]}</span>
              <span className="text-kumo-subtle">
                , {formatCents(SEAT_CENTS[viewer.seat])} {copy.overview.perMonth}
              </span>
            </p>
          </section>
          <Schedule cycle={cycle} today={data.today} />
        </aside>
      </div>
    </div>
  );
}
