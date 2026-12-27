import { redirect } from "next/navigation";

import { Centered } from "~/components/centered";
import { PretendAuthorize } from "~/components/pretend-hcb";
import { copy } from "~/lib/copy";
import { getViewer } from "~/server/auth";

export default async function Authorize({ searchParams }: PageProps<"/pretend-hcb/authorize">) {
  if (!(await getViewer())) redirect("/sign-in");
  const { state, code_challenge: challenge } = await searchParams;
  if (typeof state !== "string" || typeof challenge !== "string") redirect("/billing");
  return (
    <Centered {...copy.pretendHcb.authorize}>
      <PretendAuthorize state={state} challenge={challenge} />
    </Centered>
  );
}
