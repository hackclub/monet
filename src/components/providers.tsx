"use client";
import { Toasty } from "@cloudflare/kumo";
import { LinkProvider, type LinkComponentProps } from "@cloudflare/kumo/utils";
import { MotionConfig } from "motion/react";
import NextLink from "next/link";
import { forwardRef } from "react";
import { SkulletProvider } from "skullet/react";

import { TRPCReactProvider } from "~/trpc/react";

const AppLink = forwardRef<HTMLAnchorElement, LinkComponentProps>(function AppLink(
  { href, to, ...props },
  ref,
) {
  return <NextLink href={href ?? to ?? ""} ref={ref} {...props} />;
});

/** Skeleton bars in Kumo's own fill, which already knows light from dark. They breathe instead of shimmering. */
const skeletonTheme = {
  light: { base: "var(--color-kumo-fill)", highlight: "var(--color-kumo-fill-hover)" },
  dark: { base: "var(--color-kumo-fill)", highlight: "var(--color-kumo-fill-hover)" },
  radius: "6px",
  animation: "pulse",
  speed: "slow",
} as const;

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <TRPCReactProvider>
      <LinkProvider component={AppLink}>
        <MotionConfig reducedMotion="user">
          <SkulletProvider theme={skeletonTheme} mode="system">
            <Toasty>{children}</Toasty>
          </SkulletProvider>
        </MotionConfig>
      </LinkProvider>
    </TRPCReactProvider>
  );
}
