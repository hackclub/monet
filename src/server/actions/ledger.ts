// Only for the trial, while another bot still collects the money: compares its month with Monet's,
// and marks who paid it, so Monet does not list everyone as unpaid. Remove this at cutover.
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, ne } from "drizzle-orm";

import { cycleOn } from "~/lib/billing/calendar";
import { botMonth, compareLedger, parseMoney, parsePayments } from "~/lib/ledger-check";
import { authorize } from "~/server/api/trpc";
import type { Db } from "~/server/db";
import { bills, claudeAccounts, cycles, people } from "~/server/db/schema";
import { audit, inTransaction, lockAccount, refuse, type ActionContext, type Tx } from "./core";
import { settleBill } from "./seats";

export type Exports = { payments: string; money: string };

function rowsOf<T>({ rows, error }: { rows?: T[]; error?: string }) {
  if (!rows) throw new TRPCError({ code: "CONFLICT", message: error! });
  return rows;
}

async function compare(db: Tx | Db, today: string, input: Exports) {
  // The day after a renewal, the month to look back on is still the last one that was billed.
  const [last] = await db
    .select({ renewsOn: cycles.renewsOn })
    .from(cycles)
    .innerJoin(bills, and(eq(bills.cycleId, cycles.id), eq(bills.kind, "renewal")))
    .where(ne(bills.status, "canceled"))
    .orderBy(desc(cycles.renewsOn))
    .limit(1);
  const { renewsOn } = last ?? cycleOn(today);
  const found = await db
    .select({ bill: bills, email: claudeAccounts.claudeEmail, name: people.name })
    .from(bills)
    .innerJoin(cycles, eq(cycles.id, bills.cycleId))
    .innerJoin(claudeAccounts, eq(claudeAccounts.id, bills.accountId))
    .innerJoin(people, eq(people.id, claudeAccounts.personId))
    .where(
      and(eq(cycles.renewsOn, renewsOn), eq(bills.kind, "renewal"), ne(bills.status, "canceled")),
    )
    .orderBy(asc(people.name), asc(bills.code));
  // Someone who upgraded after paying has a second bill for the difference.
  const billed = [...Map.groupBy(found, (row) => row.email)].map(([email, theirs]) => ({
    email,
    name: theirs[0]!.name,
    cents: theirs.reduce((sum, { bill }) => sum + bill.amountCents, 0),
  }));
  const month = botMonth(renewsOn);
  const result = compareLedger(
    billed,
    rowsOf(parsePayments(input.payments, month)),
    rowsOf(parseMoney(input.money)),
  );
  const paid = new Set(result.paidEmails);
  const open = found.filter((row) => paid.has(row.email) && row.bill.status === "open");
  return { month, result, open: open.map(({ bill }) => bill) };
}

/** Changes nothing. */
export async function checkLedger(ctx: ActionContext, input: Exports) {
  authorize(ctx.viewer, "importCsv");
  const { month, result, open } = await compare(ctx.db, ctx.today, input);
  const { differences, agreed, totals } = result;
  return { month, differences, agreed, totals, toMark: open.length };
}

/** Marks the renewal bills of everyone who paid the other bot. No money moves. */
export function markTrialPaid(ctx: ActionContext, input: Exports) {
  return inTransaction(ctx, async (scope) => {
    authorize(ctx.viewer, "importCsv");
    // Once real money moves, only HCB can say that a bill is paid.
    if (process.env.DRY_RUN === "false") refuse("notInTrial");
    const { month, open } = await compare(scope.tx, ctx.today, input);
    let count = 0;
    for (const { id, accountId } of open.toSorted((a, b) => (a.accountId < b.accountId ? -1 : 1))) {
      await lockAccount(scope, accountId);
      // Read again now that nobody else can change it.
      const [bill] = await scope.tx
        .select()
        .from(bills)
        .where(and(eq(bills.id, id), eq(bills.status, "open")));
      if (!bill) continue;
      await settleBill(scope, bill);
      await audit(scope, {
        action: "trial.paid",
        target: accountId,
        after: { bill: bill.code, month },
      });
      count++;
    }
    return { count };
  });
}
