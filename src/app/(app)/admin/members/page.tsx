import { MembersView } from "~/components/members-view";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/admin/members");
  return <MembersView data={await api.pages.members()} />;
}
