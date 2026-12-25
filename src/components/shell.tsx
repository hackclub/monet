"use client";
import { Badge, Breadcrumbs, Sidebar, Tabs } from "@cloudflare/kumo";
import {
  ClockCounterClockwiseIcon,
  CreditCardIcon,
  HouseIcon,
  PlugsConnectedIcon,
  UsersIcon,
} from "@phosphor-icons/react";
import { usePathname, useRouter } from "next/navigation";

import { AccountMenu, type Account } from "~/components/account-menu";
import { Mark } from "~/components/mark";
import { ThemeToggle } from "~/components/theme-toggle";
import { useNotBuilt } from "~/components/use-not-built";
import { copy } from "~/lib/copy";

const versions = [
  { value: "/overview/statement", label: copy.topbar.versionA },
  { value: "/overview/timeline", label: copy.topbar.versionB },
];

type Props = { viewerName: string; account: Account | null; children: React.ReactNode };

export function Shell({ viewerName, account, children }: Props) {
  const path = usePathname();
  const router = useRouter();
  const notBuilt = useNotBuilt();
  return (
    <Sidebar.Provider defaultOpen>
      <Sidebar aria-label={copy.nav.label}>
        <Sidebar.Header>
          <div className="flex w-full min-w-0 items-center gap-2 px-3 group-data-[state=collapsed]/sidebar:px-2">
            <Mark className="size-4 shrink-0 text-kumo-link" />
            <span className="truncate text-sm font-semibold">{copy.app.name}</span>
          </div>
        </Sidebar.Header>
        <Sidebar.Content>
          <Sidebar.Group>
            <Sidebar.GroupLabel>{copy.nav.team}</Sidebar.GroupLabel>
            <Sidebar.Menu>
              <Sidebar.MenuButton icon={HouseIcon} href={path} active>
                {copy.nav.overview}
              </Sidebar.MenuButton>
              <Sidebar.MenuButton icon={UsersIcon} onClick={notBuilt}>
                {copy.nav.members}
              </Sidebar.MenuButton>
              <Sidebar.MenuButton icon={CreditCardIcon} onClick={notBuilt}>
                {copy.nav.billing}
              </Sidebar.MenuButton>
            </Sidebar.Menu>
          </Sidebar.Group>
          <Sidebar.Group>
            <Sidebar.GroupLabel>{copy.nav.organization}</Sidebar.GroupLabel>
            <Sidebar.Menu>
              <Sidebar.MenuButton icon={PlugsConnectedIcon} onClick={notBuilt}>
                {copy.nav.mcp}
              </Sidebar.MenuButton>
              <Sidebar.MenuButton icon={ClockCounterClockwiseIcon} onClick={notBuilt}>
                {copy.nav.activity}
              </Sidebar.MenuButton>
            </Sidebar.Menu>
          </Sidebar.Group>
        </Sidebar.Content>
        <Sidebar.Footer>
          <Sidebar.Trigger />
        </Sidebar.Footer>
      </Sidebar>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-kumo-line bg-kumo-base px-4 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="md:hidden">
              <Sidebar.Trigger />
            </span>
            <Breadcrumbs>
              <Breadcrumbs.Link href="/">{viewerName}</Breadcrumbs.Link>
              <Breadcrumbs.Separator />
              <Breadcrumbs.Current>{copy.nav.overview}</Breadcrumbs.Current>
            </Breadcrumbs>
            <Badge variant="warning">{copy.topbar.sample}</Badge>
          </div>
          <div className="flex items-center gap-2">
            {/* Only here while a version is being chosen. */}
            <Tabs
              aria-label={copy.topbar.versions}
              size="sm"
              tabs={versions}
              value={path}
              onValueChange={(href) => router.push(href)}
            />
            <ThemeToggle />
            <AccountMenu account={account} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-10">{children}</main>
      </div>
    </Sidebar.Provider>
  );
}
