"use client";
import { useKumoToastManager } from "@cloudflare/kumo";
import type { TRPCClientErrorLike } from "@trpc/client";
import { useRouter } from "next/navigation";

import { copy } from "~/lib/copy";
import type { AppRouter } from "~/server/api/root";
import { api } from "~/trpc/react";

/** Only refusals Monet wrote itself are shown as they are. */
export function explain(error: TRPCClientErrorLike<AppRouter>) {
  const code = error.data?.code;
  if (code === "CONFLICT" || code === "NOT_FOUND") return error.message;
  return code === "FORBIDDEN" ? copy.failed.forbidden : copy.failed.unknown;
}

/** What every change does afterwards: say what happened, then load the page's data again. */
export function useChange() {
  const toasts = useKumoToastManager();
  const router = useRouter();
  const cache = api.useUtils();
  return <T>(message: string | ((result: T) => string), close?: () => void) => ({
    onSuccess(result: T) {
      const title = typeof message === "string" ? message : message(result);
      toasts.add({ title, variant: "success" });
      close?.();
      void cache.members.profile.invalidate();
      router.refresh();
    },
    onError(error: TRPCClientErrorLike<AppRouter>) {
      toasts.add({ title: copy.failed.title, description: explain(error), variant: "error" });
    },
  });
}
