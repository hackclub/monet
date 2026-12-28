import { BillingView } from "~/components/billing-view";
import { PageLoad } from "~/components/page-load";
import { samples } from "~/lib/samples";
import { requirePage } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function Page({ searchParams }: PageProps<"/billing">) {
  await requirePage("/billing");
  const { hcb } = await searchParams;
  return (
    <PageLoad skeleton={<BillingView data={samples.billing} result={null} />}>
      <Loaded result={typeof hcb === "string" ? hcb : null} />
    </PageLoad>
  );
}

const Loaded = async ({ result }: { result: string | null }) => (
  <BillingView data={await api.pages.billing()} result={result} />
);
