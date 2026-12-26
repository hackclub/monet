"use client";
import { Radio } from "@cloudflare/kumo";
import { useState } from "react";

import { ActionDialog, type DialogControl } from "~/components/action-dialog";
import { useChange } from "~/components/use-change";
import { PLAN_MONTHS } from "~/lib/billing/plans";
import { copy } from "~/lib/copy";
import type { PriceView, SeatView } from "~/server/views/seats";
import { api, type RouterInputs } from "~/trpc/react";

type How = RouterInputs["members"]["setPlan"]["how"];
const text = copy.plan;

/** Whoever pays for a seat can choose it, until months are paid ahead. */
export const canChoosePlan = (seat: SeatView, me: string) =>
  seat.payer.id === me && seat.renews && !seat.paidUntil;

/** How the payer settles a seat: a bill each month, months ahead, or a monthly donation. */
export function PlanDialog({
  seat,
  prices,
  ...control
}: DialogControl & { seat: SeatView; prices: PriceView }) {
  const now: How = seat.donation ? "donation" : (seat.openPlan ?? "each_month");
  const [how, setHow] = useState<How>(now);
  const change = useChange();
  const save = api.members.setPlan.useMutation(
    change(({ how: saved }) => text.done(saved), control.onClose),
  );
  const monthly = prices.monthly[seat.renewalSeat ?? seat.seat ?? "standard"];
  // HCB allows one monthly donation for each donor, so it can only be for their own seat.
  const own = seat.personId === seat.payer.id;
  return (
    <ActionDialog
      {...control}
      title={text.title(seat.name)}
      description={text.description}
      submit={typeof how === "number" ? text.pay(monthly * how) : text.submit}
      pending={save.isPending}
      disabled={how === now}
      onSubmit={() => save.mutate({ accountId: seat.id, how })}
    >
      <Radio.Group
        legend={text.legend}
        appearance="card"
        value={String(how)}
        onValueChange={(value) => {
          const months = PLAN_MONTHS.find((option) => String(option) === value);
          setHow(months ?? (value as "each_month" | "donation"));
        }}
      >
        <Radio.Item
          value="each_month"
          label={text.eachMonth}
          description={text.eachMonthDetail(monthly)}
        />
        {PLAN_MONTHS.map((months) => (
          <Radio.Item
            key={months}
            value={String(months)}
            label={text.months(months)}
            description={text.monthsDetail(monthly * months)}
          />
        ))}
        {own && (
          <Radio.Item
            value="donation"
            label={text.donation}
            description={text.donationDetail(monthly)}
          />
        )}
      </Radio.Group>
    </ActionDialog>
  );
}
