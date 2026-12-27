import { redirect } from "next/navigation";

import { Centered } from "~/components/centered";
import { ConfirmChange } from "~/components/confirm-change";
import { copy } from "~/lib/copy";
import { getViewer } from "~/server/auth";
import { db } from "~/server/db";
import { readChange } from "~/server/mcp/changes";

const text = copy.apps.confirm;

/** The only place a change to money, seats or teams that an app asked for can go ahead. */
export default async function Confirm({ params }: PageProps<"/confirm/[id]">) {
  const { id } = await params;
  const viewer = await getViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(`/confirm/${id}`)}`);
  const change = await readChange(db, viewer, id);
  if (!change) return <Centered {...text.gone} />;
  return (
    <Centered title={text.title} description={text.description(change.app ?? copy.apps.unnamed)}>
      <ul className="grid gap-2">
        {change.summary.map((line) => (
          <li key={line} className="break-words first:font-medium">
            {line}
          </li>
        ))}
      </ul>
      <ConfirmChange id={id} />
    </Centered>
  );
}
