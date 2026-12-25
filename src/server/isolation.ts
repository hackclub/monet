// Monet must not be able to touch a live system until cutover is approved. See "Isolation" in docs/SCOPE.md.

type Env = Record<string, string | undefined>;

const LIVE_FLAGS = new Set(["LIVE_HCB", "LIVE_SLACK", "LIVE_SEATS"]);
const CREDENTIAL_NAMES =
  /^(HCB|SLACK|ANTHROPIC)_.*(TOKEN|KEY|SECRET|PASSWORD|WEBHOOK)|^CLAUDE_(API_KEY|CODE_OAUTH_TOKEN)$/;
// Published prefixes for Slack tokens and Anthropic keys. HCB tokens are only caught by name.
const CREDENTIAL_VALUES = /\b(xox[a-z]-|xapp-|sk-ant-)|hooks\.slack\.com/;

/** Lists every reason the app must not start. Never includes a value, only variable names. */
export function isolationProblems(env: Env): string[] {
  const problems: string[] = [];
  if (env.DRY_RUN && env.DRY_RUN !== "true") problems.push("DRY_RUN must be true");
  for (const [name, value] of Object.entries(env)) {
    if (!value) continue;
    if (name.startsWith("LIVE_")) {
      if (!LIVE_FLAGS.has(name)) problems.push(`${name} is not a flag Monet knows`);
      else if (value !== "false") problems.push(`${name} must be false`);
    }
    if (CREDENTIAL_NAMES.test(name) || CREDENTIAL_VALUES.test(value))
      problems.push(`${name} looks like a live HCB, Slack or Anthropic credential`);
  }
  return problems;
}
