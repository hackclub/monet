import { PageLoad } from "~/components/page-load";
import { ActivityView } from "~/components/activity-view";
import { samples } from "~/lib/samples";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/activity");
  return (
    <PageLoad skeleton={<ActivityView items={samples.activity} />}>
      <Loaded />
    </PageLoad>
  );
}

const Loaded = async () => <ActivityView items={await api.pages.activity()} />;
