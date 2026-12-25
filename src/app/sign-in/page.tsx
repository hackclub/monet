import { redirect } from "next/navigation";

import { Mark } from "~/components/mark";
import { SignInButton } from "~/components/sign-in-button";
import { copy } from "~/lib/copy";
import { getViewer, signInReady } from "~/server/auth";

export default async function SignIn({ searchParams }: PageProps<"/sign-in">) {
  if (await getViewer()) redirect("/");
  const { error } = await searchParams;
  return (
    <main className="grid min-h-svh place-items-center px-4">
      <div className="enter grid w-full max-w-sm justify-items-start gap-6">
        <Mark className="size-8 text-kumo-link" />
        <div className="grid gap-1.5">
          <h1 className="text-2xl font-semibold">{copy.signIn.title}</h1>
          <p className="text-kumo-subtle">{copy.signIn.description}</p>
        </div>
        {error && (
          <p role="alert" className="text-kumo-danger">
            {error === "access_denied" ? copy.signIn.denied : copy.signIn.failed.description}
          </p>
        )}
        {signInReady() ? (
          <SignInButton />
        ) : (
          <p className="text-kumo-subtle">{copy.signIn.notReady}</p>
        )}
      </div>
    </main>
  );
}
