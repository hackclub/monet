import { ActivityView } from "~/components/activity-view";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/activity");
  return <ActivityView items={await api.pages.activity()} />;
}
