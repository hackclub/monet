/** What an app connected to Monet's MCP server can be allowed to do. */
export const READ = "monet:read";
export const WRITE = "monet:write";
export const APP_SCOPES = ["openid", READ, WRITE, "offline_access"] as const;
export type AppScope = (typeof APP_SCOPES)[number];
/** People can leave these out and still connect the app. */
export const OPTIONAL_SCOPES: readonly AppScope[] = [WRITE, "offline_access"];
