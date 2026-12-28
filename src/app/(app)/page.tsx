import { PageLoad } from "~/components/page-load";
import { StatementOverview } from "~/components/overview/statement";
import { atLeast } from "~/lib/roles";
import { samples } from "~/lib/samples";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  const { role } = await requirePage("/");
  return (
    <PageLoad skeleton={<StatementOverview data={samples.overview(atLeast(role, "sponsor"))} />}>
      <Loaded />
    </PageLoad>
  );
}

const Loaded = async () => <StatementOverview data={await api.pages.overview()} />;
