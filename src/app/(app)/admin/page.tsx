import { PageStub } from "~/components/page-stub";
import { requirePage } from "~/server/auth";

export default async function Page() {
  await requirePage("/admin");
  return <PageStub name="adminOverview" />;
}
