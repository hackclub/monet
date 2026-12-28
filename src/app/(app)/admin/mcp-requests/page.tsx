import { PageLoad } from "~/components/page-load";
import { McpRequestsView } from "~/components/mcp-views";
import { samples } from "~/lib/samples";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/admin/mcp-requests");
  return (
    <PageLoad skeleton={<McpRequestsView data={samples.mcpRequests} />}>
      <Loaded />
    </PageLoad>
  );
}

const Loaded = async () => <McpRequestsView data={await api.pages.mcpRequests()} />;
