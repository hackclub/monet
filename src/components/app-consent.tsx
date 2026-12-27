"use client";
import { Button, Checkbox } from "@cloudflare/kumo";
import { CheckIcon } from "@phosphor-icons/react";
import { useState } from "react";

import { OPTIONAL_SCOPES, type AppScope } from "~/lib/app-scopes";
import { authClient } from "~/lib/auth-client";
import { copy } from "~/lib/copy";

const text = copy.apps.consent;

export function AppConsent({ scopes }: { scopes: AppScope[] }) {
  const [declined, setDeclined] = useState<AppScope[]>([]);
  const [pending, setPending] = useState<"allow" | "deny" | null>(null);
  const [failed, setFailed] = useState(false);
  const answer = async (accept: boolean) => {
    setPending(accept ? "allow" : "deny");
    setFailed(false);
    const { data } = await authClient.oauth2.consent({
      accept,
      ...(accept && { scope: scopes.filter((s) => !declined.includes(s)).join(" ") }),
    });
    if (data?.url) return window.location.assign(data.url);
    setPending(null);
    setFailed(true);
  };
  return (
    <div className="grid w-full gap-6">
      <ul className="grid gap-4">
        {scopes.map((scope) => (
          <li key={scope} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-3">
            {OPTIONAL_SCOPES.includes(scope) ? (
              <Checkbox
                aria-label={text.scopes[scope].title}
                checked={!declined.includes(scope)}
                onCheckedChange={(on) =>
                  setDeclined((old) => (on ? old.filter((s) => s !== scope) : [...old, scope]))
                }
              />
            ) : (
              <CheckIcon aria-hidden className="mt-0.5 size-4 text-kumo-success" />
            )}
            <div>
              <p>{text.scopes[scope].title}</p>
              <p className="text-kumo-subtle">{text.scopes[scope].detail}</p>
            </div>
          </li>
        ))}
      </ul>
      {failed && (
        <p role="alert" className="text-kumo-danger">
          {text.failed}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          variant="primary"
          loading={pending === "allow"}
          disabled={pending !== null}
          onClick={() => answer(true)}
        >
          {text.allow}
        </Button>
        <Button
          variant="ghost"
          loading={pending === "deny"}
          disabled={pending !== null}
          onClick={() => answer(false)}
        >
          {text.deny}
        </Button>
      </div>
    </div>
  );
}
