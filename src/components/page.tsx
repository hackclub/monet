"use client";
import { Empty, LayerCard, Tabs } from "@cloudflare/kumo";
import { useState } from "react";

import { GlideList } from "~/components/glide-list";

export function PageHeader({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="enter flex flex-wrap items-start justify-between gap-x-8 gap-y-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
        {detail && <p className="text-kumo-subtle">{detail}</p>}
      </div>
      {action}
    </header>
  );
}

export const Page = ({ children }: { children: React.ReactNode }) => (
  <div className="grid grid-cols-[minmax(0,1fr)] gap-10">{children}</div>
);

type Tab = { value: string; label: string; count?: number; content: React.ReactNode };
export function PageTabs({ tabs, start }: { tabs: [Tab, ...Tab[]]; start?: string }) {
  const [value, setValue] = useState(start ?? tabs[0].value);
  return (
    <div className="enter grid grid-cols-[minmax(0,1fr)] gap-6 [--i:1]">
      <Tabs
        variant="underline"
        value={value}
        onValueChange={setValue}
        tabs={tabs.map((tab) => ({
          value: tab.value,
          label: tab.count ? `${tab.label} (${tab.count})` : tab.label,
        }))}
      />
      <div key={value} className="enter">
        {tabs.find((tab) => tab.value === value)?.content}
      </div>
    </div>
  );
}

/** A card of rows, or a note about why there are none. */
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
  if (items.length === 0) return empty ? <Empty {...empty} /> : null;
  return (
    <section className="grid gap-3">
      {title && <h2 className="px-6 font-medium">{title}</h2>}
      <LayerCard className="p-2">
        <GlideList items={items} itemKey={itemKey}>
          {children}
        </GlideList>
      </LayerCard>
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
      <p className="truncate">{title}</p>
      {children && (
        <div className="flex flex-wrap items-center gap-x-3 text-kumo-subtle">{children}</div>
      )}
    </div>
  );
}

/** Shows only when something is not normal, so it stands out when it does. */
export function Flag({
  tone = "warning",
  children,
}: {
  tone?: "warning" | "danger";
  children: React.ReactNode;
}) {
  const [text, dot] =
    tone === "danger"
      ? ["text-kumo-danger", "bg-kumo-danger"]
      : ["text-kumo-warning", "bg-kumo-warning"];
  return (
    <span className={`flex items-center gap-1.5 ${text}`}>
      <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${dot}`} />
      {children}
    </span>
  );
}
