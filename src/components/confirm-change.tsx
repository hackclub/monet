"use client";
import { Button } from "@cloudflare/kumo";
import { useRouter } from "next/navigation";

import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { api } from "~/trpc/react";

const text = copy.apps.confirm;

export function ConfirmChange({ id }: { id: string }) {
  const router = useRouter();
  const change = useChange();
  const leave = () => router.replace("/");
  const confirm = api.apps.confirm.useMutation(change(text.done, leave));
  const decline = api.apps.decline.useMutation(change(text.declined, leave));
  const busy = [confirm, decline].some((m) => m.isPending || m.isSuccess);
  return (
    <div className="flex gap-2">
      <Button
        variant="primary"
        loading={confirm.isPending || confirm.isSuccess}
        disabled={busy}
        onClick={() => confirm.mutate({ id })}
      >
        {text.submit}
      </Button>
      <Button variant="ghost" disabled={busy} onClick={() => decline.mutate({ id })}>
        {text.decline}
      </Button>
    </div>
  );
}
