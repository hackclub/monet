"use client";
import { Empty, LayerCard } from "@cloudflare/kumo";

import { AddMember } from "~/components/add-member";
import { GlideList } from "~/components/glide-list";
import { Page, PageHeader, RowText } from "~/components/page";
import { Reveal } from "~/components/reveal";
import { SeatDetail, SeatPayment } from "~/components/seat-row";
import { copy } from "~/lib/copy";
import { formatCents } from "~/lib/format";
import { buildStatement } from "~/lib/statement";
import type { OverviewData } from "~/server/views/pages";
import type { SeatView } from "~/server/views/seats";
import { RecentBills, Schedule, WaitingForPayment, YourSeat } from "./parts";

/** Longer teams start folded, so the total is always in view. */
const OPEN_UP_TO = 5;

/** One sentence says what is due. Everything under it is the detail, opened when wanted. */
export function StatementOverview({ data }: { data: OverviewData }) {
  const { cycle, viewer, prices, today } = data;
  const s = buildStatement(data);
  const add = viewer.sponsor && <AddMember prices={prices} />;
  if (data.seats.length === 0 && data.recentBills.length === 0)
    return (
      <Empty
        className="enter"
        title={copy.overview.noSeat.title}
        description={viewer.sponsor ? copy.overview.noSeat.sponsor : copy.overview.noSeat.member}
        contents={add}
      />
    );

  const people = (seats: SeatView[]) => (
    <GlideList items={seats} itemKey={(seat) => seat.id}>
      {(seat) => (
        <>
          <RowText
            title={
              <>
                {seat.name}
                {seat.personId === viewer.personId && (
                  <span className="text-kumo-subtle"> ({copy.overview.you})</span>
                )}
              </>
            }
          >
            <SeatDetail seat={seat} renewsOn={cycle.renewsOn} />
          </RowText>
          <SeatPayment seat={seat} />
        </>
      )}
    </GlideList>
  );

  const late = s.cents > 0 && today > s.chargesOn;
  const covered = s.groups.length === 0 && s.own?.seat && s.own.payer.id !== viewer.personId;
  const title = late
    ? copy.statement.late(s.cents)
    : s.cents > 0
      ? copy.statement.due(s.cents, s.chargesOn)
      : covered
        ? copy.statement.covered(copy.seat[s.own!.seat!], s.own!.payer.name)
        : copy.statement.nothing;
  const detail = late
    ? copy.statement.lateDetail(s.suspendedOn)
    : s.cents > 0
      ? copy.statement.covers(s.seats, s.sources, cycle.renewsOn)
      : copy.statement.renews(cycle.renewsOn);
  // The same rule as the permission table: whoever pays decides, and anyone else asks.
  const asks =
    s.own !== null &&
    s.own.payer.id !== viewer.personId &&
    !(viewer.sponsor && s.own.team.sponsorId === viewer.personId);
  const hasBills = s.groups.length > 0 || s.selfPaying.length > 0 || data.recentBills.length > 0;
  const side = (
    <>
      {s.own && <YourSeat seat={s.own} prices={prices} asks={asks} me={viewer.personId} />}
      <Schedule cycle={cycle} today={today} />
    </>
  );
  // Someone whose sponsor pays has no bills, so what is usually beside them is the page.
  if (!hasBills)
    return (
      <Page>
        <PageHeader title={title} detail={detail} action={add} />
        <div className="enter grid max-w-2xl items-start gap-12 sm:grid-cols-2 [--i:1]">{side}</div>
      </Page>
    );
  return (
    <Page>
      <PageHeader title={title} detail={detail} action={add} />
      {s.waiting.length > 0 && <WaitingForPayment seats={s.waiting} today={today} />}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-12 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-16">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-12">
          {(s.groups.length > 0 || s.selfPaying.length > 0) && (
            <section aria-label={copy.statement.next} className="enter [--i:2]">
              {s.groups.length > 0 && (
                <LayerCard className="p-2">
                  {s.groups.map((group) => (
                    <Reveal
                      key={group.id}
                      defaultOpen={group.members.length <= OPEN_UP_TO}
                      label={
                        <span className="font-medium">
                          {group.label ?? copy.statement.noSource}
                        </span>
                      }
                      aside={
                        <span className="font-medium tabular-nums">{formatCents(group.cents)}</span>
                      }
                    >
                      <div className="pb-4">{people(group.members)}</div>
                    </Reveal>
                  ))}
                  <div className="mx-4 flex items-baseline justify-between border-t border-kumo-line py-5">
                    <span className="font-medium">{copy.statement.total}</span>
                    <span className="text-xl font-semibold tabular-nums">
                      {formatCents(s.cents)}
                    </span>
                  </div>
                </LayerCard>
              )}
              {s.selfPaying.length > 0 && (
                <div className="mt-2 px-2 text-kumo-subtle">
                  <Reveal
                    label={
                      s.collecting
                        ? copy.statement.alreadyPaid(s.selfPaying.length)
                        : copy.statement.notOnBill(s.selfPaying.length)
                    }
                  >
                    {people(s.selfPaying)}
                  </Reveal>
                </div>
              )}
            </section>
          )}
          <RecentBills bills={data.recentBills} />
        </div>
        <aside className="enter grid gap-10 [--i:3]">{side}</aside>
      </div>
    </Page>
  );
}
