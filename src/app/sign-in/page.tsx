import { redirect } from "next/navigation";

import { Centered } from "~/components/centered";
import { SignInButton } from "~/components/sign-in-button";
import { copy } from "~/lib/copy";
import { afterSignIn } from "~/lib/pages";
import { getViewer, signInReady } from "~/server/auth";

export default async function SignIn({ searchParams }: PageProps<"/sign-in">) {
  const { error, next } = await searchParams;
  const to = afterSignIn(next);
  if (await getViewer()) redirect(to);
  return (
    <Centered title={copy.signIn.title} description={copy.signIn.description}>
      {error && (
        <p role="alert" className="text-kumo-danger">
          {error === "access_denied" ? copy.signIn.denied : copy.signIn.failed.description}
        </p>
      )}
      {signInReady() ? (
        <SignInButton to={to} />
      ) : (
        <p className="text-kumo-subtle">{copy.signIn.notReady}</p>
      )}
    </Centered>
  );
}
