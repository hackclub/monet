import { SkeletonLine } from "@cloudflare/kumo";

import { copy } from "~/lib/copy";

export default function Loading() {
  return (
    <output aria-label={copy.loading} className="grid gap-10">
      <div className="grid max-w-md gap-3">
        <SkeletonLine className="h-8" />
        <SkeletonLine />
      </div>
      <div className="grid gap-6">
        {[0, 1, 2, 3].map((row) => (
          <SkeletonLine key={row} className="h-10" />
        ))}
      </div>
    </output>
  );
}
