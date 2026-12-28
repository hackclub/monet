"use client";
import { Collapsible } from "@cloudflare/kumo";
import { CaretRightIcon } from "@phosphor-icons/react";

/** A row that opens to show more. The whole row is the button. */
export function Reveal({
  label,
  aside,
  defaultOpen = false,
  children,
}: {
  label: React.ReactNode;
  aside?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Collapsible.Root defaultOpen={defaultOpen}>
      <Collapsible.Trigger className="group flex w-full items-center gap-3 rounded-lg px-3 py-3 sm:px-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-kumo-focus">
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate">{label}</span>
          <CaretRightIcon
            aria-hidden
            size={12}
            className="shrink-0 text-kumo-subtle transition-transform duration-300 ease-glide group-data-panel-open:rotate-90 motion-reduce:transition-none"
          />
        </span>
        {aside}
      </Collapsible.Trigger>
      <Collapsible.Panel className="h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-300 ease-glide data-ending-style:h-0 data-ending-style:opacity-0 data-starting-style:h-0 data-starting-style:opacity-0 motion-reduce:transition-none">
        {children}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
