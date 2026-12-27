// Every web request the server makes goes through guardedFetch. It is installed over the global
// fetch, so libraries such as better-auth are covered too. The database connection is separate.

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
const REMOTE = new Set(["auth.hackclub.com", "api.airtable.com"]);

export class BlockedRequestError extends Error {
  constructor(host: string) {
    super(
      `Blocked a request to ${host}. Monet may only call localhost, Hack Club Auth and Airtable.`,
    );
    this.name = "BlockedRequestError";
  }
}

export function isAllowed(url: URL) {
  if (LOCAL.has(url.hostname)) return url.protocol === "http:" || url.protocol === "https:";
  return REMOTE.has(url.hostname) && url.protocol === "https:" && url.port === "";
}

export function createGuardedFetch(realFetch: typeof fetch): typeof fetch {
  const guarded = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!isAllowed(url)) throw new BlockedRequestError(url.host);
    const mode = init?.redirect ?? (input instanceof Request ? input.redirect : "follow");
    // A redirect could lead anywhere, so it is refused instead of followed.
    return realFetch(input, { ...init, redirect: mode === "manual" ? "manual" : "error" });
  };
  return Object.assign(guarded, realFetch);
}

const INSTALLED = Symbol.for("monet.guardedFetch");

export function installOutboundGuard() {
  const scope = globalThis as typeof globalThis & { [INSTALLED]?: true };
  if (scope[INSTALLED]) return;
  scope[INSTALLED] = true;
  globalThis.fetch = createGuardedFetch(globalThis.fetch);
}
