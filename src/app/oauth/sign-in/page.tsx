import { Centered } from "~/components/centered";
import { SignInButton } from "~/components/sign-in-button";
import { copy } from "~/lib/copy";

/** Apps send people here first. Signing in goes on to the consent page by itself. */
export default function SignInForApp() {
  return (
    <Centered {...copy.apps.signIn}>
      <SignInButton to="/" />
    </Centered>
  );
}
