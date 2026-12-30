"use client";
import { Anchor } from "~/components/anchor";
import { AddMember } from "~/components/add-member";
import { GlideList } from "~/components/glide-list";
import { LinkEmail } from "~/components/link-email";
import { MemberName } from "~/components/member-profile";
import { Card, Nothing, Page, PageHeader, RowText } from "~/components/page";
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
      <Page>
        <Nothing
          title={copy.overview.noSeat.title}
          description={viewer.sponsor ? copy.overview.noSeat.sponsor : copy.overview.noSeat.member}
          contents={add}
        />
        <LinkEmail asked={data.asked} />
      </Page>
    );

  const people = (seats: SeatView[]) => (
    <GlideList items={seats} itemKey={(seat) => seat.id}>
      {(seat) => (
        <>
          <RowText
            title={
              <>
                <MemberName seat={seat} />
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
  return (
    <Page>
      <PageHeader greeting title={title} detail={detail} action={add} />
      {s.waiting.length > 0 && <WaitingForPayment seats={s.waiting} today={today} />}
      {(s.groups.length > 0 || s.selfPaying.length > 0) && (
        <section aria-label={copy.statement.next} className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {s.groups.length > 0 && (
            <Card className="p-1 sm:p-2">
              {s.groups.map((group) => (
                <Reveal
                  key={group.id}
                  defaultOpen={group.members.length <= OPEN_UP_TO}
                  label={
                    <span className="flex items-center gap-3 font-medium">
                      <Anchor kind={group.label ? "organization" : "bill"} />
                      <span className="truncate">{group.label ?? copy.statement.noSource}</span>
                    </span>
                  }
                  aside={
                    <span className="font-medium tabular-nums">{formatCents(group.cents)}</span>
                  }
                >
                  <div className="pb-4">{people(group.members)}</div>
                </Reveal>
              ))}
              <div className="mx-3 flex items-baseline justify-between border-t border-kumo-line py-4 sm:mx-4">
                <span className="font-medium">{copy.statement.total}</span>
                <span className="font-serif text-2xl tabular-nums">{formatCents(s.cents)}</span>
              </div>
            </Card>
          )}
          {s.selfPaying.length > 0 && (
            <Card className="p-1 sm:p-2">
              <Reveal
                label={
                  s.collecting
                    ? copy.statement.alreadyPaid(s.selfPaying.length)
                    : copy.statement.notOnBill(s.selfPaying.length)
                }
              >
                {people(s.selfPaying)}
              </Reveal>
            </Card>
          )}
        </section>
      )}
      {!s.own && <LinkEmail asked={data.asked} />}
      {s.own && <YourSeat seat={s.own} prices={prices} asks={asks} me={viewer.personId} />}
      <Schedule cycle={cycle} today={today} />
      <RecentBills bills={data.recentBills} />
    </Page>
  );
}
