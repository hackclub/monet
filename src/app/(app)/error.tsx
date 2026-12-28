"use client";
import { Button } from "@cloudflare/kumo";

import { Nothing } from "~/components/page";
import { copy } from "~/lib/copy";

/** Says nothing about the cause. The details are in the server's log. */
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Nothing
      title={copy.pageError.title}
      description={copy.pageError.description}
      contents={<Button onClick={() => retry()}>{copy.pageError.retry}</Button>}
    />
  );
}
