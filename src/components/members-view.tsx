"use client";
import { Input, Table } from "@cloudflare/kumo";
import { useState } from "react";

import { AddMember } from "~/components/add-member";
import { MemberName } from "~/components/member-profile";
import { Card, Nothing, Page, PageHeader } from "~/components/page";
import { SeatMenu } from "~/components/seat-menu";
import { SeatDetail, SeatPayment } from "~/components/seat-row";
import { copy } from "~/lib/copy";
import type { MembersData } from "~/server/views/pages";

const text = copy.membersPage;

export function MembersView({ data }: { data: MembersData }) {
  const [search, setSearch] = useState("");
  const { seats, options } = data;
  const wanted = search.trim().toLowerCase();
  const shown = seats.filter((seat) =>
    [seat.name, seat.email, seat.team.name, seat.team.sponsor, seat.purpose ?? ""].some((value) =>
      value.toLowerCase().includes(wanted),
    ),
  );
  return (
    <Page wide>
      <PageHeader
        title={copy.pages.members.title}
        detail={copy.pages.members.detail}
        action={
          options.teams.length > 0 && <AddMember prices={options.prices} teams={options.teams} />
        }
      />
      {seats.length === 0 ? (
        <Nothing {...text.empty} />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <Input
            type="search"
            aria-label={text.search}
            placeholder={text.search}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="max-w-sm"
          />
          {shown.length === 0 ? (
            <Nothing {...text.noMatch} />
          ) : (
            <Card className="overflow-x-auto [&_:is(td,th):first-child]:pl-4 [&_:is(td,th):last-child]:pr-4 sm:[&_:is(td,th):first-child]:pl-6">
              <Table>
                <Table.Header className="[&_th]:bg-kumo-canvas [&_th]:text-sm [&_th]:font-medium [&_th]:text-kumo-subtle">
                  <Table.Row>
                    <Table.Head>{text.columns.member}</Table.Head>
                    <Table.Head>{text.columns.team}</Table.Head>
                    <Table.Head>{text.columns.purpose}</Table.Head>
                    <Table.Head>{text.columns.seat}</Table.Head>
                    <Table.Head>{text.columns.payer}</Table.Head>
                    <Table.Head className="text-right">{text.columns.owed}</Table.Head>
                    <Table.Head />
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {shown.map((seat) => (
                    <Table.Row
                      key={seat.id}
                      className="group/row relative border-b border-kumo-line last:border-0 even:bg-transparent hover:bg-kumo-tint"
                    >
                      <Table.Cell>
                        <p className="font-medium whitespace-nowrap">
                          <MemberName seat={seat} />
                        </p>
                        <p className="text-kumo-subtle">{seat.email}</p>
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap">
                        <p>{seat.team.name}</p>
                        <p className="text-kumo-subtle">
                          {seat.personId === seat.team.sponsorId
                            ? text.ownSeat
                            : text.sponsoredBy(seat.team.sponsor)}
                        </p>
                      </Table.Cell>
                      <Table.Cell className="min-w-48">{seat.purpose}</Table.Cell>
                      <Table.Cell className="whitespace-nowrap">
                        <div className="grid justify-items-start gap-1 *:whitespace-nowrap">
                          <SeatDetail seat={seat} renewsOn={options.prices.renewsOn} />
                        </div>
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap">{seat.payer.name}</Table.Cell>
                      <Table.Cell className="text-right whitespace-nowrap">
                        <SeatPayment seat={seat} />
                      </Table.Cell>
                      <Table.Cell className="text-right">
                        <SeatMenu seat={seat} options={options} me={data.me} operator />
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            </Card>
          )}
        </div>
      )}
    </Page>
  );
}
