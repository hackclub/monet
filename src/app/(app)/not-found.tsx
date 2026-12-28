import Link from "next/link";

import { copy } from "~/lib/copy";

export default function NotFound() {
  return (
    <div className="grid justify-items-start gap-6">
      <div className="grid gap-1.5">
        <h1 className="font-serif text-3xl tracking-tight">{copy.notFound.title}</h1>
        <p className="text-kumo-subtle">{copy.notFound.description}</p>
      </div>
      <Link href="/" className="text-kumo-link hover:underline">
        {copy.notFound.back}
      </Link>
    </div>
  );
}
