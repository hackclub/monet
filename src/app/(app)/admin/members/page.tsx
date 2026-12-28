import { PageLoad } from "~/components/page-load";
import { MembersView } from "~/components/members-view";
import { samples } from "~/lib/samples";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/admin/members");
  return (
    <PageLoad skeleton={<MembersView data={samples.members} />}>
      <Loaded />
    </PageLoad>
  );
}

const Loaded = async () => <MembersView data={await api.pages.members()} />;
