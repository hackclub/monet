import { redirect } from "next/navigation";

import { Centered } from "~/components/centered";
import { PretendDonate } from "~/components/pretend-hcb";
import { copy } from "~/lib/copy";
import { getViewer } from "~/server/auth";

const word = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");

export default async function Donate({ searchParams }: PageProps<"/pretend-hcb/donate">) {
  if (!(await getViewer())) redirect("/sign-in");
  const { name, message, amount, monthly } = await searchParams;
  return (
    <Centered {...copy.pretendHcb.donate}>
      <PretendDonate
        name={word(name)}
        message={word(message)}
        cents={Number(word(amount)) || 0}
        monthly={monthly === "true"}
      />
    </Centered>
  );
}
