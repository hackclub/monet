import { PageLoad } from "~/components/page-load";
import { QueueView } from "~/components/queue-view";
import { samples } from "~/lib/samples";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/admin/queue");
  return (
    <PageLoad skeleton={<QueueView data={samples.queue} />}>
      <Loaded />
    </PageLoad>
  );
}

const Loaded = async () => <QueueView data={await api.pages.queue()} />;
