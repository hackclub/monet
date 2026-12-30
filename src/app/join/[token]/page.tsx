import { redirect } from "next/navigation";

import { Centered } from "~/components/centered";
import { ClaimSeat } from "~/components/claim-seat";
import { copy } from "~/lib/copy";
import { readSetupLink } from "~/server/actions/claim";
import { getViewer } from "~/server/auth";
import { db } from "~/server/db";

const text = copy.join;

export default async function Join({ params }: PageProps<"/join/[token]">) {
  const { token } = await params;
  const viewer = await getViewer();
  if (!viewer) redirect(`/sign-in?next=${encodeURIComponent(`/join/${token}`)}`);
  const found = await readSetupLink(db, viewer, token);
  if (!found) return <Centered title={text.bad.title} description={text.bad.description} />;
  if (found.kind === "linked") redirect("/");
  if (found.kind === "ownTeam")
    return <Centered title={text.yours.title(found.name)} description={text.yours.description} />;
  return (
    <Centered
      title={text.title(found.name)}
      description={text.description(found.email, found.team, viewer.name)}
    >
      <ClaimSeat token={token} />
    </Centered>
  );
}
