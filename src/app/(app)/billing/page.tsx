import { BillingView } from "~/components/billing-view";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page() {
  await requirePage("/billing");
  return <BillingView data={await api.pages.billing()} />;
}
