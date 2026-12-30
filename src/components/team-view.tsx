"use client";
import { AddMember } from "~/components/add-member";
import { LinkRequests } from "~/components/link-email";
import { Page, PageHeader, PageTabs, Rows, RowText } from "~/components/page";
import { MemberName } from "~/components/member-profile";
import { SeatMenu } from "~/components/seat-menu";
import { SeatDetail } from "~/components/seat-row";
import { Answer, Transfers } from "~/components/transfers";
import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { formatCents } from "~/lib/format";
import type { TeamData } from "~/server/views/pages";
import { api } from "~/trpc/react";

export function TeamView({ data }: { data: TeamData }) {
  const { seats, moves, links, requests, options, me } = data;
  const { monthly, today, renewsOn } = options.prices;
  const change = useChange();
  const answer = api.members.answerSeatRequest.useMutation(
    change(({ status }) => copy.answer[status]),
  );
  const price = (seat: (typeof seats)[number]) => {
    const kind = seat.renewalSeat ?? seat.seat;
    return seat.renews && kind ? monthly[kind] : 0;
  };
  const holding = seats.filter((seat) => seat.renews);
  return (
    <Page>
      <PageHeader
        title={copy.pages.team.title}
        detail={
          holding.length > 0
            ? copy.teamPage.summary(
                holding.length,
                holding.reduce((sum, seat) => sum + price(seat), 0),
              )
            : undefined
        }
        action={<AddMember prices={options.prices} />}
      />
      <Rows title={copy.teamPage.requests} items={requests} itemKey={(r) => r.id}>
        {(request) => (
          <>
            <RowText title={copy.teamPage.wants(request.name, copy.seat[request.seat])}>
              {request.seat === "premium" && copy.teamPage.wantsDetail(today.upgrade)}
            </RowText>
            <Answer
              name={request.name}
              pending={answer.isPending && answer.variables.requestId === request.id}
              onAnswer={(accept) => answer.mutate({ requestId: request.id, accept })}
            />
          </>
        )}
      </Rows>
      <LinkRequests title={copy.link.section} links={links} />
      <PageTabs
        title={copy.teamPage.section}
        tabs={[
          {
            value: "members",
            label: copy.teamPage.tabs.members,
            content: (
              <Rows items={seats} itemKey={(seat) => seat.id} empty={copy.teamPage.empty}>
                {(seat) => (
                  <>
                    <RowText
                      title={
                        <>
                          <MemberName seat={seat} />
                          {seat.personId === me && (
                            <span className="text-kumo-subtle"> ({copy.overview.you})</span>
                          )}
                        </>
                      }
                    >
                      <SeatDetail seat={seat} renewsOn={renewsOn} />
                      {seat.payer.id !== me && <span>{copy.teamPage.selfPays}</span>}
                    </RowText>
                    <SeatMenu seat={seat} options={options} me={me} />
                    <span className="w-16 text-right font-medium tabular-nums">
                      {price(seat) > 0 && formatCents(price(seat))}
                    </span>
                  </>
                )}
              </Rows>
            ),
          },
          {
            value: "transfers",
            label: copy.teamPage.tabs.transfers,
            count: moves.length,
            content: <Transfers moves={moves} empty={copy.teamPage.noTransfers} />,
          },
        ]}
      />
    </Page>
  );
}
