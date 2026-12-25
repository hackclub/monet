import { TeamView } from "~/components/team-view";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/team");
  return <TeamView data={await api.pages.team()} />;
}
