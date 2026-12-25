"use client";
import { Badge, Button, DropdownMenu, LayerCard, Table, Text } from "@cloudflare/kumo";
import { DotsThreeIcon, PlusIcon } from "@phosphor-icons/react";

import { useNotBuilt } from "~/components/use-not-built";
import { copy } from "~/lib/copy";
import { formatCents, formatDay } from "~/lib/format";
import type { Member, Overview } from "~/server/sample/overview";

export function PageTitle() {
  const notBuilt = useNotBuilt();
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-2xl font-semibold">{copy.pages.overview.title}</h1>
      <Button variant="primary" icon={PlusIcon} onClick={notBuilt}>
        {copy.overview.addMember}
      </Button>
    </div>
  );
}

export function SeatStatus({ status }: { status: Member["status"] }) {
  return (
    <Badge variant={status === "active" ? "success" : "warning"} appearance="dot">
      {copy.status[status]}
    </Badge>
  );
}

export function MemberName({ member, you }: { member: Member; you: boolean }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <span className="truncate font-medium">{member.name}</span>
        {you && <Badge variant="secondary">{copy.overview.you}</Badge>}
      </div>
      <div className="truncate text-kumo-subtle">{member.email}</div>
    </div>
  );
}

export function RowActions({ name }: { name: string }) {
  const notBuilt = useNotBuilt();
  const { actions } = copy.overview;
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button
            variant="ghost"
            size="sm"
            shape="square"
            icon={DotsThreeIcon}
            aria-label={copy.overview.rowActions(name)}
          />
        }
      />
      <DropdownMenu.Content>
        <DropdownMenu.Item onClick={notBuilt}>{actions.seat}</DropdownMenu.Item>
        <DropdownMenu.Item onClick={notBuilt}>{actions.payer}</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onClick={notBuilt}>{actions.suspend}</DropdownMenu.Item>
        <DropdownMenu.Item variant="danger" onClick={notBuilt}>
          {actions.remove}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}

export function RecentBillsTable({ bills }: { bills: Overview["recentBills"] }) {
  return (
    <section className="grid gap-3">
      <Text as="h2" variant="heading">
        {copy.overview.recentBills}
      </Text>
      <LayerCard className="relative overflow-x-auto p-0">
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.Head>{copy.table.bill}</Table.Head>
              <Table.Head>{copy.table.date}</Table.Head>
              <Table.Head>{copy.table.status}</Table.Head>
              <Table.Head className="text-right">{copy.table.amount}</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {bills.map((bill) => (
              <Table.Row key={bill.code}>
                <Table.Cell>
                  <span className="font-medium">{copy.billKind[bill.kind]}</span>
                  <span className="text-kumo-subtle">
                    {" "}
                    {bill.detail}, {bill.code}
                  </span>
                </Table.Cell>
                <Table.Cell className="whitespace-nowrap">{formatDay(bill.on)}</Table.Cell>
                <Table.Cell>
                  <Badge variant="success" appearance="dot">
                    {copy.billStatus[bill.status]}
                  </Badge>
                </Table.Cell>
                <Table.Cell className="text-right tabular-nums">
                  {formatCents(bill.cents)}
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </LayerCard>
    </section>
  );
}
