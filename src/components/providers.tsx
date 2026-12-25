"use client";
import { Toasty } from "@cloudflare/kumo";
import { LinkProvider, type LinkComponentProps } from "@cloudflare/kumo/utils";
import { MotionConfig } from "motion/react";
import NextLink from "next/link";
import { forwardRef } from "react";

import { TRPCReactProvider } from "~/trpc/react";

const AppLink = forwardRef<HTMLAnchorElement, LinkComponentProps>(function AppLink(
  { href, to, ...props },
  ref,
) {
  return <NextLink href={href ?? to ?? ""} ref={ref} {...props} />;
});

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <TRPCReactProvider>
      <LinkProvider component={AppLink}>
        <MotionConfig reducedMotion="user">
          <Toasty>{children}</Toasty>
        </MotionConfig>
      </LinkProvider>
    </TRPCReactProvider>
  );
}
