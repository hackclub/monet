"use client";
import { Empty } from "@cloudflare/kumo";

import { copy } from "~/lib/copy";
import type { PageName } from "~/lib/pages";

/** Holds a page's place until build step 6. */
export function PageStub({ name }: { name: Exclude<PageName, "overview"> }) {
  const { title, empty } = copy.pages[name];
  return (
    <div className="enter grid gap-8">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <Empty title={copy.notBuilt.title} description={empty} />
    </div>
  );
}
