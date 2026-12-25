import { McpServersView } from "~/components/mcp-views";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/mcp-servers");
  return <McpServersView data={await api.pages.mcpServers()} />;
}
