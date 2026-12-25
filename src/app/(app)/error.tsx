"use client";
import { Button, Empty } from "@cloudflare/kumo";

import { copy } from "~/lib/copy";

/** Says nothing about the cause. The details are in the server's log. */
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Empty
      title={copy.pageError.title}
      description={copy.pageError.description}
      contents={<Button onClick={() => retry()}>{copy.pageError.retry}</Button>}
    />
  );
}
