import { BillingView } from "~/components/billing-view";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page({ searchParams }: PageProps<"/billing">) {
  await requirePage("/billing");
  const { hcb } = await searchParams;
  return (
    <BillingView data={await api.pages.billing()} result={typeof hcb === "string" ? hcb : null} />
  );
}
