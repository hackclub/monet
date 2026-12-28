import { McpServersView } from "~/components/mcp-views";
import { PageLoad } from "~/components/page-load";
import { env } from "~/env";
import { samples } from "~/lib/samples";
import { requirePage } from "~/server/auth";
import { mcpAddress } from "~/server/mcp/grants";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/mcp-servers");
  const address = mcpAddress(env.BETTER_AUTH_URL);
  return (
    <PageLoad skeleton={<McpServersView data={samples.mcpServers} address={address} />}>
      <Loaded address={address} />
    </PageLoad>
  );
}

const Loaded = async ({ address }: { address: string }) => (
  <McpServersView data={await api.pages.mcpServers()} address={address} />
);
