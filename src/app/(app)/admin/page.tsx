import { AdminView } from "~/components/admin-view";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/admin");
  return <AdminView data={await api.pages.admin()} />;
}
