// Email about money. Hack Club forbids using the Loops API, so Monet fills in columns on one
// Airtable row per person. Email Tools copies columns that start with "Loops - " to Loops, where a
// workflow for each kind sends the email. See https://github.com/hackclub/email-tools.
import { and, asc, eq, gt, isNull } from "drizzle-orm";

import { formatCents } from "~/lib/format";
import type { Db } from "~/server/db";
import { outbox, people, user } from "~/server/db/schema";

/** Loops shares one set of names with every Hack Club program, so each starts with "monet". */
const KINDS = {
  bill: "monetBill",
  renewal: "monetBill",
  charge_failed: "monetChargeFailed",
  final_notice: "monetFinalNotice",
  suspended: "monetSuspended",
} as const;
type Notice = keyof typeof KINDS;
export const isEmailed = (notice: string): notice is Notice => Object.hasOwn(KINDS, notice);

export const PERSON = "Hack Club Auth ID";
export type Row = Record<string, string>;

export interface PeopleTable {
  /** Only then are the columns named so that Email Tools picks them up. */
  live: boolean;
  /** Adds each row, or updates the one with the same Hack Club Auth ID. */
  save(rows: Row[]): Promise<void>;
}

/** Keeps rows in memory, for development and tests. */
export class PretendTable implements PeopleTable {
  live = false;
  rows: Row[] = [];
  async save(rows: Row[]) {
    this.rows.push(...rows);
  }
}

/** Every column an email can use. Its workflow starts when the "At" column changes. */
export const emailColumns = (live: boolean) =>
  [...new Set(Object.values(KINDS))].flatMap((kind) =>
    ["At", "Amount", "Code"].map((part) => `${live ? "Loops" : "Dry run"} - ${kind}${part}`),
  );

const MINUTE = 60_000;
/** Email Tools can take 5 minutes to copy a row, and a person has one set of columns per kind. */
const GAP = 10 * MINUTE;
/** After this a message could be wrong by the time it arrives. */
const TOO_LATE = 48 * 60 * MINUTE;
/** Loops cuts values off at 500 characters. */
const LONGEST = 450;

type Person = { id: string; hcaId: string | null; email: string };
type Bills = Map<string, number>;
type Payload = { to: string; notice: Notice; cents: number; code: string };

/** Fills in the columns for new messages. */
export async function deliverEmails(db: Db, table: PeopleTable, now = new Date()) {
  const done = { emails: 0, noEmail: 0 };
  const email = eq(outbox.channel, "email");
  const waiting = await db
    .select()
    .from(outbox)
    // Messages from the dry run must never go out later, so live sending skips them.
    .where(and(email, isNull(outbox.handledAt), table.live ? eq(outbox.dryRun, false) : undefined))
    .orderBy(asc(outbox.createdAt), asc(outbox.id));
  if (waiting.length === 0) return done;

  const slot = ({ to, notice }: Payload) => `${to}:${KINDS[notice]}`;
  const recent = await db
    .select({ payload: outbox.payload })
    .from(outbox)
    .where(and(email, isNull(outbox.error), gt(outbox.handledAt, new Date(+now - GAP))));
  const taken = new Set(recent.map((row) => slot(row.payload as Payload)));
  const addresses = new Map(
    (
      await db
        .select({ id: people.id, hcaId: people.hcaId, email: user.email })
        .from(people)
        .innerJoin(user, eq(user.personId, people.id))
    ).map((person) => [person.id, person]),
  );

  // Messages of one kind that wait together become one email with a total.
  const together = new Map<string, { person: Person; notice: Notice; at: Date; bills: Bills }>();
  const written: string[] = [];
  for (const { id, payload, createdAt } of waiting) {
    const message = payload as Payload;
    const giveUp = (error: string) =>
      db.update(outbox).set({ handledAt: now, error }).where(eq(outbox.id, id));
    if (+now - +createdAt > TOO_LATE) {
      await giveUp("too_late");
      continue;
    }
    // Monet learns an address when someone signs in, so nobody has one before that.
    const person = addresses.get(message.to);
    if (!person?.hcaId) {
      await giveUp("no_email");
      done.noEmail++;
      continue;
    }
    const key = slot(message);
    if (taken.has(key)) continue;
    const { notice, code, cents } = message;
    const bills: Bills = together.get(key)?.bills ?? new Map();
    together.set(key, { person, notice, at: createdAt, bills: bills.set(code, cents) });
    written.push(id);
  }
  if (written.length === 0) return done;

  const rows = new Map<string, Row>();
  for (const { person, notice, at, bills } of together.values()) {
    const column = `${table.live ? "Loops" : "Dry run"} - ${KINDS[notice]}`;
    rows.set(person.id, {
      ...rows.get(person.id),
      [PERSON]: person.hcaId!,
      Email: person.email,
      [`${column}At`]: at.toISOString(),
      [`${column}Amount`]: formatCents([...bills.values()].reduce((sum, cents) => sum + cents, 0)),
      [`${column}Code`]: [...bills.keys()].join(", ").slice(0, LONGEST),
    });
  }

  // Marked afterwards, unlike Slack: writing the same time twice does not start a workflow again.
  await table.save([...rows.values()]);
  for (const id of written)
    await db
      .update(outbox)
      .set({ handledAt: now, sentAt: table.live ? now : null })
      .where(eq(outbox.id, id));
  done.emails = together.size;
  return done;
}
