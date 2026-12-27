"use client";
import { Button, useKumoToastManager } from "@cloudflare/kumo";
import { useState } from "react";

import { authClient } from "~/lib/auth-client";
import { copy } from "~/lib/copy";

export function SignInButton({ to }: { to: string }) {
  const toasts = useKumoToastManager();
  const [loading, setLoading] = useState(false);
  const signIn = async () => {
    setLoading(true);
    const { error } = await authClient.signIn.social({
      provider: "hackclub",
      callbackURL: to,
      errorCallbackURL: to === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(to)}`,
    });
    if (!error) return;
    setLoading(false);
    toasts.add({ ...copy.signIn.failed, variant: "error" });
  };
  return (
    <Button variant="primary" loading={loading} onClick={signIn}>
      {copy.signIn.button}
    </Button>
  );
}
