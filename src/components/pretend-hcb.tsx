"use client";
// The pages of the pretend HCB. The real ones are on HCB's own site.
import { Button } from "@cloudflare/kumo";

import { useChange } from "~/components/use-change";
import { copy } from "~/lib/copy";
import { formatCents } from "~/lib/format";
import { api } from "~/trpc/react";

const text = copy.pretendHcb;

export function PretendAuthorize({ state, challenge }: { state: string; challenge: string }) {
  // Always back to Monet, wherever the link that opened this page came from.
  const back = (answer: Record<string, string>) =>
    window.location.assign(`/api/hcb/callback?${new URLSearchParams({ state, ...answer })}`);
  const change = useChange();
  const { onError } = change("");
  const allow = api.pretend.authorize.useMutation({ onSuccess: back, onError });
  return (
    <div className="flex gap-2">
      <Button
        variant="primary"
        loading={allow.isPending || allow.isSuccess}
        onClick={() => allow.mutate({ challenge })}
      >
        {text.allow}
      </Button>
      <Button onClick={() => back({ error: "access_denied" })}>{copy.dialog.cancel}</Button>
    </div>
  );
}

type Donation = { name: string; message: string; cents: number; monthly: boolean };
export function PretendDonate(donation: Donation) {
  const change = useChange();
  const donate = api.pretend.donate.useMutation(change(text.donated));
  if (donate.isSuccess) return <p>{text.thanks}</p>;
  return (
    <>
      <dl className="grid w-full gap-3">
        {(
          [
            [text.name, donation.name],
            [text.message, donation.message],
            [text.amount, text.each(formatCents(donation.cents), donation.monthly)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex justify-between gap-6">
            <dt className="text-kumo-subtle">{label}</dt>
            <dd className="text-right">{value}</dd>
          </div>
        ))}
      </dl>
      <Button variant="primary" loading={donate.isPending} onClick={() => donate.mutate(donation)}>
        {text.submit}
      </Button>
    </>
  );
}
