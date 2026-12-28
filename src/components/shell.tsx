"use client";
import { Badge, Sidebar } from "@cloudflare/kumo";
import {
  ClockCounterClockwiseIcon,
  CreditCardIcon,
  GaugeIcon,
  HouseIcon,
  IdentificationCardIcon,
  PlugsConnectedIcon,
  PlugsIcon,
  TrayIcon,
  UsersIcon,
} from "@phosphor-icons/react";
import { usePathname } from "next/navigation";

import { AccountMenu } from "~/components/account-menu";
import { Mark } from "~/components/mark";
import { copy } from "~/lib/copy";
import { PAGES, type PageName } from "~/lib/pages";
import { atLeast, type Role } from "~/lib/roles";

const ICONS = {
  overview: HouseIcon,
  team: UsersIcon,
  billing: CreditCardIcon,
  mcpServers: PlugsConnectedIcon,
  activity: ClockCounterClockwiseIcon,
  adminOverview: GaugeIcon,
  queue: TrayIcon,
  members: IdentificationCardIcon,
  mcpRequests: PlugsIcon,
} satisfies Record<PageName, unknown>;

type Props = { name: string; role: Role; children: React.ReactNode };

export function Shell({ name, role, children }: Props) {
  const path = usePathname();
  // This only decides which links to show. Each page checks access itself.
  const pages = Object.entries(PAGES).filter(([, page]) => atLeast(role, page.minimum));
  const current = pages.find(([href]) => href === path)?.[1];
  const title = current ? copy.pages[current.name].title : copy.notFound.title;
  return (
    <Sidebar.Provider
      defaultOpen
      className="[--sidebar-active-bg:light-dark(#e8e6dc,#141413)] [--sidebar-bg:var(--color-kumo-elevated)]"
    >
      {/* Kumo sizes this to its links, so pin it to the window. */}
      <Sidebar aria-label={copy.nav.label} className="md:sticky md:top-0 md:h-svh">
        <Sidebar.Header className="h-14 border-0 px-[11px] group-not-data-[state=collapsed]/sidebar:pl-6.5">
          <span className="flex min-w-0 flex-1 items-center gap-2 group-data-[state=collapsed]/sidebar:hidden">
            <Mark className="size-4.5 shrink-0 text-kumo-brand" />
            <span className="truncate font-serif text-xl font-medium tracking-tight">
              {copy.app.name}
            </span>
          </span>
          <Sidebar.Trigger />
        </Sidebar.Header>
        <Sidebar.Content>
          {(["team", "organization", "admin"] as const).map((group) => {
            const links = pages.filter(([, page]) => page.group === group);
            return (
              links.length > 0 && (
                <Sidebar.Group key={group}>
                  <Sidebar.GroupLabel className="**:text-xs **:font-normal">
                    {copy.nav[group]}
                  </Sidebar.GroupLabel>
                  <Sidebar.Menu>
                    {links.map(([href, page]) => (
                      <Sidebar.MenuButton
                        key={href}
                        icon={ICONS[page.name]}
                        href={href}
                        active={href === path}
                        className="text-base font-normal"
                      >
                        {copy.pages[page.name].title}
                      </Sidebar.MenuButton>
                    ))}
                  </Sidebar.Menu>
                </Sidebar.Group>
              )
            );
          })}
        </Sidebar.Content>
        <Sidebar.Footer className="h-16 px-[11px] group-not-data-[state=collapsed]/sidebar:px-[11px]">
          <AccountMenu name={name} role={role} />
        </Sidebar.Footer>
      </Sidebar>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 px-3 sm:px-5">
          <span className="md:hidden">
            <Sidebar.Trigger />
          </span>
          <span className="truncate font-medium md:hidden">{title}</span>
          <Badge variant="warning" className="ml-auto">
            {copy.topbar.dryRun}
          </Badge>
        </header>
        {/* One reading column, as in Claude's settings. Only a page with a wide table asks for more. */}
        <main className="mx-auto w-full max-w-4xl px-4 pt-6 pb-20 has-data-wide:max-w-7xl sm:px-8 lg:pt-10">
          {children}
        </main>
      </div>
    </Sidebar.Provider>
  );
}
