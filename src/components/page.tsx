"use client";
import { Badge, Empty, LayerCard, Tabs } from "@cloudflare/kumo";
import { useState } from "react";

import { GlideList } from "~/components/glide-list";
import { Mark } from "~/components/mark";

export function PageHeader({
  title,
  detail,
  action,
  greeting = false,
}: {
  title: string;
  detail?: string;
  action?: React.ReactNode;
  /** For a home page: the mark and a larger line, like the one Claude opens with. */
  greeting?: boolean;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
      <div className="grid gap-2">
        <h1
          className={`font-serif tracking-tight text-balance tabular-nums ${greeting ? "text-3xl sm:text-4xl" : "text-3xl"}`}
        >
          {greeting && (
            <Mark className="mr-3 inline-block size-[0.8em] align-[-0.06em] text-kumo-brand" />
          )}
          {title}
        </h1>
        {detail && <p className="text-kumo-subtle">{detail}</p>}
      </div>
      {action}
    </header>
  );
}

export const Page = ({ wide, children }: { wide?: boolean; children: React.ReactNode }) => (
  <div data-wide={wide || undefined} className="grid grid-cols-[minmax(0,1fr)] gap-8">
    {children}
  </div>
);

/** Every section on a page starts with this, so they line up and match. */
export const Heading = ({ children }: { children: React.ReactNode }) => (
  <h2 className="text-lg font-semibold">{children}</h2>
);

/** The white sheet that everything on a page sits on. What is inside keeps 8px corners and 8px of space. */
export const Card = ({ className = "", ...props }: React.ComponentProps<typeof LayerCard>) => (
  <LayerCard {...props} className={`rounded-2xl ${className}`} />
);

/** Says why there is nothing here, where the rows would be. */
export const Nothing = ({
  className = "",
  ...props
}: Pick<
  React.ComponentProps<typeof Empty>,
  "title" | "description" | "contents" | "className"
>) => (
  <Card>
    <Empty {...props} className={`border-0 bg-transparent ${className}`} />
  </Card>
);

type Tab = { value: string; label: string; count?: number; content: React.ReactNode };
/** The parts of one page: what they are together, then a switch between them. */
export function PageTabs({
  title,
  tabs,
  start,
}: {
  title: string;
  tabs: [Tab, ...Tab[]];
  start?: string;
}) {
  const [value, setValue] = useState(start ?? tabs[0].value);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3">
        <Heading>{title}</Heading>
        <span aria-hidden className="h-4 w-px bg-kumo-interact max-sm:hidden" />
        <Tabs
          variant="segmented"
          className="w-fit max-w-full"
          aria-label={title}
          value={value}
          onValueChange={setValue}
          tabs={tabs.map((tab) => ({
            value: tab.value,
            label: (
              <span className="flex gap-2">
                {tab.label}
                {tab.count ? (
                  <span className="text-kumo-subtle tabular-nums">{tab.count}</span>
                ) : null}
              </span>
            ),
          }))}
        />
      </div>
      <div key={value}>{tabs.find((tab) => tab.value === value)?.content}</div>
    </div>
  );
}

/** Rows with a thin line between them, or a note about why there are none. */
export function Rows<T>({
  title,
  items,
  itemKey,
  empty,
  children,
}: {
  title?: string;
  items: readonly T[];
  itemKey: (item: T) => string;
  empty?: { title: string; description: string };
  children: (item: T) => React.ReactNode;
}) {
  if (items.length === 0) return empty ? <Nothing {...empty} /> : null;
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {title && <Heading>{title}</Heading>}
      <Card className="p-1 sm:p-2">
        <GlideList items={items} itemKey={itemKey}>
          {children}
        </GlideList>
      </Card>
    </section>
  );
}

/** The left side of a row: what it is, and a quieter line under it. */
export function RowText({
  title,
  children,
}: {
  title: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate font-medium">{title}</p>
      {children && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-kumo-subtle">
          {children}
        </div>
      )}
    </div>
  );
}

/** A status. Seats show one only when something is not normal. Bills always say if they are paid. */
export function Flag({
  tone = "warning",
  children,
}: {
  tone?: "warning" | "danger" | "success";
  children: React.ReactNode;
}) {
  return (
    <Badge
      variant={tone === "danger" ? "error" : tone}
      className="max-w-full whitespace-normal tabular-nums"
    >
      {children}
    </Badge>
  );
}
