"use client";
import { Badge, Breadcrumbs, Sidebar } from "@cloudflare/kumo";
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
import { ThemeToggle } from "~/components/theme-toggle";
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
    <Sidebar.Provider defaultOpen>
      {/* Kumo sizes this to its links, so pin it to the window. */}
      <Sidebar aria-label={copy.nav.label} className="md:sticky md:top-0 md:h-svh">
        <Sidebar.Header>
          <div className="flex w-full min-w-0 items-center gap-2 px-3 group-data-[state=collapsed]/sidebar:px-2">
            <Mark className="size-4 shrink-0 text-kumo-link" />
            <span className="truncate text-sm font-semibold">{copy.app.name}</span>
          </div>
        </Sidebar.Header>
        <Sidebar.Content>
          {(["team", "organization", "admin"] as const).map((group) => {
            const links = pages.filter(([, page]) => page.group === group);
            return (
              links.length > 0 && (
                <Sidebar.Group key={group}>
                  <Sidebar.GroupLabel>{copy.nav[group]}</Sidebar.GroupLabel>
                  <Sidebar.Menu>
                    {links.map(([href, page]) => (
                      <Sidebar.MenuButton
                        key={href}
                        icon={ICONS[page.name]}
                        href={href}
                        active={href === path}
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
        <Sidebar.Footer>
          <Sidebar.Trigger />
        </Sidebar.Footer>
      </Sidebar>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 items-center justify-between gap-4 border-b border-kumo-line bg-kumo-base px-4 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="md:hidden">
              <Sidebar.Trigger />
            </span>
            <span className="truncate font-medium sm:hidden">{title}</span>
            <div className="max-sm:hidden">
              <Breadcrumbs>
                <Breadcrumbs.Link href="/">{copy.app.name}</Breadcrumbs.Link>
                <Breadcrumbs.Separator />
                <Breadcrumbs.Current>{title}</Breadcrumbs.Current>
              </Breadcrumbs>
            </div>
            <Badge variant="warning">{copy.topbar.dryRun}</Badge>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <AccountMenu name={name} role={role} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-8 lg:px-12 lg:py-14">
          {children}
        </main>
      </div>
    </Sidebar.Provider>
  );
}
