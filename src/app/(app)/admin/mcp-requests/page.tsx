import { McpRequestsView } from "~/components/mcp-views";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/admin/mcp-requests");
  return <McpRequestsView data={await api.pages.mcpRequests()} />;
}
