// Compares a trial month with the bot that bills people today. It reads two exports: the bot's
// Payments table from Airtable, and the clearinghouse's transactions from HCB. Nothing here has
// side effects.
import { copy } from "~/lib/copy";
import { readCsv } from "~/lib/csv";

const PAYMENT_COLUMNS = [
  "person",
  "Month",
  "date of payment",
  "txn",
  "payment-id-confirmation",
] as const;
const MONEY_COLUMNS = ["date", "memo", "amount_cents"] as const;

export type Payment = {
  /** The email the bot knows them by, which is the one they use for Claude. */
  email: string;
  code: string;
  paid: boolean;
  /** The HCB transaction that paid it. One can pay for several people. */
  txn: string;
};
export type MoneyIn = { on: string; memo: string; cents: number };
export type TrialBill = { email: string; name: string; cents: number };

const monthOf = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
/** The bot bills by calendar month, such as "January 2027". That is the month Claude renews in. */
export const botMonth = (renewsOn: string) => monthOf.format(new Date(`${renewsOn}T00:00:00Z`));

type Read<T> = { rows: T[]; error?: never } | { error: string; rows?: never };

export function parsePayments(csv: string, month: string): Read<Payment> {
  const text = copy.ledger;
  const { rows, error } = readCsv(csv, PAYMENT_COLUMNS);
  if (error !== undefined) return { error: `${text.payments}: ${error}` };
  const payments: Payment[] = [];
  for (const { line, read } of rows) {
    if (read("Month").toLowerCase() !== month.toLowerCase()) continue;
    const email = read("person").toLowerCase();
    if (!/^[^\s@,]+@[^\s@,]+$/.test(email))
      return { error: `${text.payments}: ${text.value(line, "person")}` };
    payments.push({
      email,
      code: read("payment-id-confirmation"),
      paid: read("date of payment") !== "",
      txn: read("txn"),
    });
  }
  return payments.length > 0 ? { rows: payments } : { error: text.noMonth(month) };
}

/** Only money that came in. Refunds and transfers out are left out. */
export function parseMoney(csv: string): Read<MoneyIn> {
  const text = copy.ledger;
  const { rows, error } = readCsv(csv, MONEY_COLUMNS);
  if (error !== undefined) return { error: `${text.money}: ${error}` };
  const money: MoneyIn[] = [];
  for (const { line, read } of rows) {
    const [on, amount] = [read("date"), read("amount_cents")];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on))
      return { error: `${text.money}: ${text.value(line, "date")}` };
    if (!/^-?\d+$/.test(amount))
      return { error: `${text.money}: ${text.value(line, "amount_cents")}` };
    if (Number(amount) > 0) money.push({ on, memo: read("memo"), cents: Number(amount) });
  }
  return { rows: money };
}

export type Difference = {
  kind: "not_paid" | "no_record" | "no_bill" | "not_in_ledger" | "unexplained";
  /** A person, several for one transfer, or what HCB calls the money. */
  who: string;
  detail: string;
  cents: number | null;
};

/**
 * HCB's export has no payment codes and no transaction IDs, so a transfer is matched by its amount:
 * what Monet billed for everyone the bot says it paid for.
 */
export function compareLedger(bills: TrialBill[], payments: Payment[], money: MoneyIn[]) {
  const differences: Difference[] = [];
  const byEmail = Map.groupBy(payments, (payment) => payment.email);
  const billOf = new Map(bills.map((bill) => [bill.email, bill]));
  const paid = new Set(payments.filter((one) => one.paid).map((one) => one.email));

  for (const { email, name, cents } of bills) {
    if (paid.has(email)) continue;
    const kind = byEmail.has(email) ? ("not_paid" as const) : ("no_record" as const);
    differences.push({ kind, who: name, detail: email, cents });
  }
  for (const [email, theirs] of byEmail)
    if (!billOf.has(email))
      differences.push({
        kind: "no_bill",
        who: email,
        detail: theirs.map((one) => one.code).join(", "),
        cents: null,
      });

  // Without a transaction, each payment stands on its own.
  const transfers = Map.groupBy(
    payments.filter((one) => one.paid),
    (one) => one.txn || `${one.email} ${one.code}`,
  );
  const left = [...money];
  for (const group of transfers.values()) {
    const emails = [...new Set(group.map((one) => one.email))];
    // Monet has no price for someone it did not bill, and that is listed above already.
    if (!emails.every((email) => billOf.has(email))) continue;
    const cents = emails.reduce((sum, email) => sum + billOf.get(email)!.cents, 0);
    const at = left.findIndex((one) => one.cents === cents);
    if (at >= 0) left.splice(at, 1);
    else
      differences.push({
        kind: "not_in_ledger",
        who: emails.map((email) => billOf.get(email)!.name).join(", "),
        detail: group.map((one) => one.code).join(", "),
        cents,
      });
  }
  for (const { on, memo, cents } of left)
    differences.push({ kind: "unexplained", who: memo, detail: on, cents });

  const sum = (list: { cents: number }[]) => list.reduce((total, one) => total + one.cents, 0);
  const agreed = bills.filter((bill) => paid.has(bill.email));
  return {
    differences,
    agreed: agreed.length,
    paidEmails: agreed.map((bill) => bill.email),
    totals: { monet: sum(bills), paid: sum(agreed), ledger: sum(money) },
  };
}
