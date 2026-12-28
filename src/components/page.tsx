"use client";
import { Empty, Tabs } from "@cloudflare/kumo";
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
    <header className="enter flex flex-wrap items-start justify-between gap-x-8 gap-y-6">
      <div className="grid gap-2">
        <h1
          className={`font-serif tracking-tight text-balance ${greeting ? "text-3xl sm:text-4xl" : "text-3xl"}`}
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
  <div data-wide={wide || undefined} className="grid grid-cols-[minmax(0,1fr)] gap-10">
    {children}
  </div>
);

/** Every section on a page starts with this, so they line up and match. */
export const Heading = ({ children }: { children: React.ReactNode }) => (
  <h2 className="text-lg font-semibold">{children}</h2>
);

/** Says why there is nothing here, on the page itself instead of in a box. */
export const Nothing = ({
  className = "",
  ...props
}: Pick<
  React.ComponentProps<typeof Empty>,
  "title" | "description" | "contents" | "className"
>) => <Empty {...props} className={`border-0 bg-transparent ${className}`} />;

type Tab = { value: string; label: string; count?: number; content: React.ReactNode };
export function PageTabs({ tabs, start }: { tabs: [Tab, ...Tab[]]; start?: string }) {
  const [value, setValue] = useState(start ?? tabs[0].value);
  return (
    <div className="enter grid grid-cols-[minmax(0,1fr)] gap-6 [--i:1]">
      <Tabs
        variant="segmented"
        className="w-fit max-w-full"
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
    <section className="grid grid-cols-[minmax(0,1fr)] gap-2">
      {title && <Heading>{title}</Heading>}
      <GlideList items={items} itemKey={itemKey} bleed>
        {children}
      </GlideList>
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
