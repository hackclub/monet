"use client";
import { Skeleton } from "skullet/react";
import { Suspense } from "react";

import { copy } from "~/lib/copy";

/**
 * A page slides up once, as one piece. If its data is not there yet, a skeleton measured from
 * `skeleton`, the same page with sample data, holds its place.
 * Not Skullet's own SkeletonSuspense: that keeps a copy of the loaded page in localStorage, with
 * names in its labels, and has no way to turn it off. Here Skullet only ever sees sample data.
 */
export const PageLoad = ({
  skeleton,
  children,
}: {
  skeleton: React.ReactNode;
  children: React.ReactNode;
}) => (
  <div className="slide-up">
    <Suspense
      fallback={
        <Skeleton loading label={copy.loading}>
          {skeleton}
        </Skeleton>
      }
    >
      {children}
    </Suspense>
  </div>
);
