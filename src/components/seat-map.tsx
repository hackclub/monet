import { Badge } from "@cloudflare/kumo";

import { Anchor } from "~/components/anchor";
import { Card } from "~/components/page";
import { copy } from "~/lib/copy";
import type { AdminData } from "~/server/views/pages";

const text = copy.adminPage;
const COLORS = {
  standard: "bg-anchor-sky",
  premium: "bg-anchor-clay",
  waiting: "bg-anchor-ochre",
  free: "bg-kumo-fill",
} as const;
const KINDS = ["standard", "premium", "waiting", "free"] as const;

/** Every Claude seat there is, one square each, so what is left can be seen instead of worked out. */
export function SeatMap({ seats, few }: { seats: AdminData["seats"]; few: boolean }) {
  const { limit, taken, standard, premium, waiting } = seats;
  const free = Math.max(0, limit - taken);
  const counts = { standard, premium, waiting, free };
  return (
    <Card className="grid gap-6 p-6">
      <div className="flex items-center gap-3">
        <Anchor kind="seat" />
        <h2 className="flex-1 text-lg font-semibold">{text.seats}</h2>
        <Badge variant={few ? "warning" : "success"} className="tabular-nums">
          {text.freeShare(free, limit)}
        </Badge>
      </div>
      <p className="grid gap-1">
        <span className="font-serif text-4xl tracking-tight tabular-nums">{taken}</span>
        <span className="text-kumo-subtle">{text.used(limit)}</span>
      </p>
      {/* The list below says the same in words. */}
      <div aria-hidden className="grid grid-cols-25 gap-1 sm:grid-cols-50">
        {KINDS.flatMap((kind) =>
          Array.from({ length: counts[kind] }, (_, i) => (
            <span key={`${kind}${i}`} className={`aspect-square rounded-xs ${COLORS[kind]}`} />
          )),
        )}
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-2 border-t border-kumo-line pt-4">
        {KINDS.map((kind) => (
          <div key={kind} className="flex items-center gap-2">
            <span aria-hidden className={`size-2 rounded-xs ${COLORS[kind]}`} />
            <dt className="text-kumo-subtle">{text.kinds[kind]}</dt>
            <dd className="font-medium tabular-nums">{counts[kind]}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
