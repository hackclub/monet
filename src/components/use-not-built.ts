"use client";
import { useKumoToastManager } from "@cloudflare/kumo";

import { copy } from "~/lib/copy";

export function useNotBuilt() {
  const toasts = useKumoToastManager();
  return () => void toasts.add(copy.notBuilt);
}
