"use client";
import { DropdownMenu } from "@cloudflare/kumo";
import { CaretUpDownIcon, MoonIcon, SignOutIcon, SunIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";

import { useTheme } from "~/components/use-theme";
import { authClient } from "~/lib/auth-client";
import { copy } from "~/lib/copy";
import type { Role } from "~/lib/roles";

const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  return [words[0], words.length > 1 ? words.at(-1) : ""]
    .map((word) => [...(word ?? "")][0])
    .join("");
};

/** Sits at the bottom of the sidebar. Only the initials show while the sidebar is folded. */
export function AccountMenu({ name, role }: { name: string; role: Role }) {
  const router = useRouter();
  const { dark, toggle } = useTheme();
  const signOut = async () => {
    await authClient.signOut();
    router.push("/sign-in");
    router.refresh();
  };
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <button
            type="button"
            aria-label={copy.account(name, copy.role[role])}
            className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg p-2 text-left outline-none group-data-[state=collapsed]/sidebar:w-auto group-data-[state=collapsed]/sidebar:p-1 hover:bg-(--sidebar-active-bg) focus-visible:ring-2 focus-visible:ring-kumo-focus data-popup-open:bg-(--sidebar-active-bg)"
          >
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-kumo-contrast text-[11px] font-medium text-kumo-inverse uppercase">
              {initials(name)}
            </span>
            <span className="grid min-w-0 flex-1 group-data-[state=collapsed]/sidebar:hidden">
              <span className="truncate leading-5">{name}</span>
              <span className="truncate text-xs text-kumo-subtle">{copy.role[role]}</span>
            </span>
            <CaretUpDownIcon
              aria-hidden
              className="shrink-0 text-kumo-subtle group-data-[state=collapsed]/sidebar:hidden"
            />
          </button>
        }
      />
      <DropdownMenu.Content side="top" align="start" className="min-w-56 rounded-xl">
        <DropdownMenu.Item icon={dark ? SunIcon : MoonIcon} onClick={toggle}>
          {dark ? copy.topbar.toLight : copy.topbar.toDark}
        </DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item icon={SignOutIcon} onClick={signOut}>
          {copy.signIn.signOut}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}
