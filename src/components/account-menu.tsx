"use client";
import { Button, DropdownMenu } from "@cloudflare/kumo";
import { useRouter } from "next/navigation";

import { authClient } from "~/lib/auth-client";
import { copy } from "~/lib/copy";
import type { Role } from "~/lib/roles";

export type Account = { name: string; role: Role };

export function AccountMenu({ account }: { account: Account | null }) {
  const router = useRouter();
  if (!account)
    return (
      <Button size="sm" onClick={() => router.push("/sign-in")}>
        {copy.signIn.short}
      </Button>
    );
  const signOut = async () => {
    await authClient.signOut();
    router.push("/sign-in");
    router.refresh();
  };
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger render={<Button size="sm">{account.name}</Button>} />
      <DropdownMenu.Content>
        <DropdownMenu.Group>
          <DropdownMenu.Label>{copy.role[account.role]}</DropdownMenu.Label>
          <DropdownMenu.Item onClick={signOut}>{copy.signIn.signOut}</DropdownMenu.Item>
        </DropdownMenu.Group>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}
