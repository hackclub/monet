import { TimelineOverview } from "~/components/overview/timeline";
import { api } from "~/trpc/server";

export default async function Page() {
  return <TimelineOverview data={await api.overview.get()} />;
}
