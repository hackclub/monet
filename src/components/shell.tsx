"use client";
import { Badge, Breadcrumbs, Sidebar, useSidebar } from "@cloudflare/kumo";
import {
  BuildingsIcon,
  CaretDownIcon,
  ClockCounterClockwiseIcon,
  CreditCardIcon,
  GaugeIcon,
  HouseIcon,
  IdentificationCardIcon,
  PlugsConnectedIcon,
  PlugsIcon,
  ShieldCheckIcon,
  TrayIcon,
  UsersIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react";
import { usePathname } from "next/navigation";
import { Suspense, use, useId, useState } from "react";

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

/** Each group of pages, and the page its name leads to, if it has one. */
const GROUPS = {
  team: { icon: UsersThreeIcon, home: "/" },
  organization: { icon: BuildingsIcon, home: null },
  admin: { icon: ShieldCheckIcon, home: "/admin" },
} as const;
type Group = keyof typeof GROUPS;

/** Work waiting on a page. Null when the numbers could not be read: the links matter more. */
export type Waiting = Partial<Record<PageName, number>> | null;
type Props = {
  name: string;
  role: Role;
  waiting: Promise<Waiting>;
  children: React.ReactNode;
};
type Page = { name: PageName; group: Group; parent?: string };

/** One column for the breadcrumbs and the page, so both start on the same line. */
const COLUMN = "mx-auto w-full max-w-4xl px-4 group-has-data-wide/page:max-w-7xl sm:px-8";

export function Shell({ name, role, waiting, children }: Props) {
  const path = usePathname();
  // This only decides which links to show. Each page checks access itself.
  const pages: [string, Page][] = Object.entries(PAGES).filter(([, page]) =>
    atLeast(role, page.minimum),
  );
  return (
    <Sidebar.Provider
      defaultOpen
      className="[--sidebar-active-bg:light-dark(#d9d6c9,#3b3a37)] [--sidebar-bg:var(--color-kumo-elevated)]"
    >
      {/* Kumo sizes this to its links, so pin it to the window. */}
      <Sidebar aria-label={copy.nav.label} className="md:sticky md:top-0 md:h-svh">
        <Sidebar.Header className="h-16 border-0 px-3 group-not-data-[state=collapsed]/sidebar:pl-6">
          <span className="flex min-w-0 flex-1 items-center gap-3 group-data-[state=collapsed]/sidebar:hidden">
            <Mark className="size-4 shrink-0 text-kumo-brand" />
            <span className="truncate font-serif text-xl font-medium tracking-tight">
              {copy.app.name}
            </span>
          </span>
          <Sidebar.Trigger className="size-8 focus-visible:ring-kumo-focus" />
        </Sidebar.Header>
        <Sidebar.Content className="group-not-data-[state=collapsed]/sidebar:**:data-[sidebar=viewport]:px-3">
          {(["team", "organization", "admin"] as const).map((group) => {
            const links = pages.filter(([, page]) => page.group === group);
            return (
              links.length > 0 && (
                <NavGroup key={group} label={copy.nav[group]}>
                  {links.map(([href, page], i) => (
                    <NavLink
                      key={href}
                      href={href}
                      page={page}
                      active={href === path}
                      last={i === links.length - 1}
                      waiting={waiting}
                    />
                  ))}
                </NavGroup>
              )
            );
          })}
        </Sidebar.Content>
        <Sidebar.Footer className="h-16 px-3 group-not-data-[state=collapsed]/sidebar:px-3">
          <AccountMenu name={name} role={role} />
        </Sidebar.Footer>
      </Sidebar>
      <div className="group/page flex min-w-0 flex-1 flex-col">
        <header className={`flex h-16 shrink-0 items-center gap-2 ${COLUMN}`}>
          <span className="-ml-2 md:hidden">
            <Sidebar.Trigger className="size-8 focus-visible:ring-kumo-focus" />
          </span>
          <Trail path={path} page={pages.find(([href]) => href === path)?.[1]} />
          <Badge variant="warning" className="ml-auto">
            {copy.topbar.dryRun}
          </Badge>
        </header>
        {/* One reading column, as in Claude's settings. Only a page with a wide table asks for more. */}
        <main className={`pt-4 pb-16 sm:pt-6 ${COLUMN}`}>{children}</main>
      </div>
    </Sidebar.Provider>
  );
}

/** Where this page is in Monet. Switching between parts of one page belongs to the page. */
function Trail({ path, page }: { path: string; page?: Page }) {
  if (!page)
    return (
      <Breadcrumbs>
        <Breadcrumbs.Current>{copy.notFound.title}</Breadcrumbs.Current>
      </Breadcrumbs>
    );
  const { icon: GroupIcon, home } = GROUPS[page.group];
  const Icon = ICONS[page.name];
  const groupIcon = <GroupIcon size={16} />;
  return (
    <Breadcrumbs>
      {home && home !== path ? (
        <Breadcrumbs.Link href={home} icon={groupIcon}>
          {copy.nav[page.group]}
        </Breadcrumbs.Link>
      ) : (
        <span className="flex shrink-0 items-center gap-1 text-kumo-subtle">
          {groupIcon}
          {copy.nav[page.group]}
        </span>
      )}
      <Breadcrumbs.Separator />
      <Breadcrumbs.Current icon={<Icon size={16} className="text-kumo-subtle" />}>
        {copy.pages[page.name].title}
      </Breadcrumbs.Current>
    </Breadcrumbs>
  );
}

/** Folds away. When the whole sidebar is folded to icons there is no name to press, so all show. */
function NavGroup({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(true);
  const { state, isMobile } = useSidebar();
  const icons = !isMobile && state === "collapsed";
  const shown = open || icons;
  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel className="*:*:mt-4 *:*:mb-1 *:*:px-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          inert={icons}
          onClick={() => setOpen(!open)}
          className="flex h-8 w-full cursor-pointer items-center gap-1 rounded-lg px-3 outline-none hover:text-kumo-default focus-visible:ring-2 focus-visible:ring-kumo-focus focus-visible:ring-inset"
        >
          {label}
          <CaretDownIcon
            aria-hidden
            size={12}
            className={`transition-transform duration-200 ease-glide motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
          />
        </button>
      </Sidebar.GroupLabel>
      <div
        id={id}
        inert={!shown}
        className={`grid transition-[grid-template-rows] duration-200 ease-glide motion-reduce:transition-none ${shown ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <Sidebar.Menu className="min-h-0 overflow-hidden">{children}</Sidebar.Menu>
      </div>
    </Sidebar.Group>
  );
}

type NavLinkProps = {
  href: string;
  page: Page;
  active: boolean;
  last: boolean;
  waiting: Promise<Waiting>;
};
function NavLink({ href, page, active, last, waiting }: NavLinkProps) {
  const Icon = ICONS[page.name];
  const link = (
    <Sidebar.MenuButton
      icon={<Icon className={`size-4 shrink-0 ${active ? "" : "text-kumo-subtle"}`} aria-hidden />}
      href={href}
      active={active}
      aria-current={active ? "page" : undefined}
      tooltip={copy.pages[page.name].title}
      className="min-h-10 text-base font-normal focus-visible:ring-2 focus-visible:ring-kumo-focus focus-visible:ring-inset data-active:font-medium md:min-h-8"
    >
      {copy.pages[page.name].title}
      <Suspense>
        <Count waiting={waiting} name={page.name} />
      </Suspense>
    </Sidebar.MenuButton>
  );
  if (!page.parent) return <Sidebar.MenuItem>{link}</Sidebar.MenuItem>;
  // A line drops from the middle of the parent's icon and curves in to each page under it.
  return (
    <Sidebar.MenuItem className="group-not-data-[state=collapsed]/sidebar:pl-8">
      <span
        aria-hidden
        className="pointer-events-none absolute -top-px left-5 h-[calc(50%+1px)] w-3 rounded-bl-lg border-b border-l border-kumo-interact group-data-[state=collapsed]/sidebar:hidden"
      />
      {!last && (
        <span
          aria-hidden
          className="pointer-events-none absolute -top-px -bottom-px left-5 w-px bg-kumo-interact group-data-[state=collapsed]/sidebar:hidden"
        />
      )}
      {link}
    </Sidebar.MenuItem>
  );
}

function Count({ waiting, name }: { waiting: Promise<Waiting>; name: PageName }) {
  const count = use(waiting)?.[name];
  if (!count) return null;
  return (
    <span className="ml-auto text-sm font-normal text-kumo-subtle tabular-nums">
      <span aria-hidden>{count}</span>
      <span className="sr-only">{copy.nav.waiting(count)}</span>
    </span>
  );
}
