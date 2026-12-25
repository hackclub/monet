"use client";
import { Button } from "@cloudflare/kumo";
import { MoonIcon, SunIcon } from "@phosphor-icons/react";
import { useSyncExternalStore } from "react";

import { copy } from "~/lib/copy";
import { THEME_KEY } from "~/lib/theme";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-mode"] });
  return () => observer.disconnect();
}

export function ThemeToggle() {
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
  return (
    <Button
      variant="ghost"
      shape="square"
      icon={dark ? SunIcon : MoonIcon}
      aria-label={dark ? copy.topbar.toLight : copy.topbar.toDark}
      onClick={toggle}
    />
  );
}
