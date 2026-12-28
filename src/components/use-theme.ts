"use client";
import { useSyncExternalStore } from "react";

import { THEME_KEY } from "~/lib/theme";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-mode"] });
  return () => observer.disconnect();
}

/** Which mode the page is in, and a way to switch it. */
export function useTheme() {
  const dark = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.mode === "dark",
    () => false,
  );
  const toggle = () => {
    const mode = dark ? "light" : "dark";
    const apply = () => {
      document.documentElement.dataset.mode = mode;
    };
    // Fades between the two modes where the browser can, and switches at once where it cannot.
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !document.startViewTransition) apply();
    else document.startViewTransition(apply);
    try {
      localStorage.setItem(THEME_KEY, mode);
    } catch {
      // Storage is blocked, so the choice lasts for this page only.
    }
  };
  return { dark, toggle };
}
