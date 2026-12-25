import { StatementOverview } from "~/components/overview/statement";
import { api } from "~/trpc/server";

export default async function Page() {
  return <StatementOverview data={await api.overview.get()} />;
}
