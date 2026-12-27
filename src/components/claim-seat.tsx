"use client";
import { Button } from "@cloudflare/kumo";
import { useRouter } from "next/navigation";

import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { api } from "~/trpc/react";

export function ClaimSeat({ token }: { token: string }) {
  const router = useRouter();
  const change = useChange();
  const claim = api.setup.claim.useMutation(change(copy.join.done, () => router.replace("/")));
  return (
    <Button
      variant="primary"
      loading={claim.isPending || claim.isSuccess}
      onClick={() => claim.mutate({ token })}
    >
      {copy.join.submit}
    </Button>
  );
}
