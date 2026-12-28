import { PageLoad } from "~/components/page-load";
import { AdminView } from "~/components/admin-view";
import { samples } from "~/lib/samples";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/admin");
  return (
    <PageLoad skeleton={<AdminView data={samples.admin} />}>
      <Loaded />
    </PageLoad>
  );
}

const Loaded = async () => <AdminView data={await api.pages.admin()} />;
