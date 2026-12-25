import { StatementOverview } from "~/components/overview/statement";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/");
  return <StatementOverview data={await api.pages.overview()} />;
}
