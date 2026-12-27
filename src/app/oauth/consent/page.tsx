import { eq } from "drizzle-orm";

import { AppConsent } from "~/components/app-consent";
import { Centered } from "~/components/centered";
import { SignInButton } from "~/components/sign-in-button";
import { APP_SCOPES } from "~/lib/app-scopes";
import { copy } from "~/lib/copy";
import { getViewer } from "~/server/auth";
import { db } from "~/server/db";
import { oauthClient } from "~/server/db/schema";
import { returnsTo } from "~/server/mcp/grants";

const text = copy.apps;

export default async function Consent({ searchParams }: PageProps<"/oauth/consent">) {
  const { client_id: id, redirect_uri: uri, scope } = await searchParams;
  const viewer = await getViewer();
  if (!viewer)
    return (
      <Centered {...text.signIn}>
        <SignInButton to="/" />
      </Centered>
    );
  const [app] =
    typeof id === "string"
      ? await db.select().from(oauthClient).where(eq(oauthClient.clientId, id))
      : [];
  if (!app || typeof uri !== "string" || typeof scope !== "string")
    return <Centered {...text.bad} />;
  const asked = scope.split(" ");
  return (
    <Centered
      title={text.consent.title(app.name ?? text.unnamed)}
      description={
        <>
          {text.consent.description(viewer.name)} {text.consent.unverified(returnsTo([uri]))}
        </>
      }
    >
      <AppConsent scopes={APP_SCOPES.filter((known) => asked.includes(known))} />
    </Centered>
  );
}
