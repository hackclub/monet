import { PageLoad } from "~/components/page-load";
import { TeamView } from "~/components/team-view";
import { samples } from "~/lib/samples";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/team");
  return (
    <PageLoad skeleton={<TeamView data={samples.team} />}>
      <Loaded />
    </PageLoad>
  );
}

const Loaded = async () => <TeamView data={await api.pages.team()} />;
