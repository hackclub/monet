import { McpServersView } from "~/components/mcp-views";
import { env } from "~/env";
import { requirePage } from "~/server/auth";
import { mcpAddress } from "~/server/mcp/grants";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/mcp-servers");
  return (
    <McpServersView data={await api.pages.mcpServers()} address={mcpAddress(env.BETTER_AUTH_URL)} />
  );
}
