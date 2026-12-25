import { QueueView } from "~/components/queue-view";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/admin/queue");
  return <QueueView data={await api.pages.queue()} />;
}
