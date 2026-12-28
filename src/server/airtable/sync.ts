// Copies teams, seats and bills to Airtable, and brings back what people may edit there: team
// names and purposes. Money and seats are decided in Monet's own database, so a change to any
// other column is put back. Monet never deletes a row, and ignores rows and columns it did not add.
import { asc, desc, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { audit, jobScope, lockAccount, type Scope } from "~/server/actions/core";
import { savePurpose } from "~/server/actions/seats";
import type { Db } from "~/server/db";
import {
  airtableEdits,
  bills,
  claudeAccounts,
  cycles,
  memberships,
  people,
  teams,
} from "~/server/db/schema";
import type { Airtable, AirtableRow, Column, Fields } from "./client";

export type Base = Pick<Airtable, "list" | "create" | "update">;

/**
 * How Monet knows which row is which. Names can be the same, so this is the first column, which
 * Airtable uses as the name of a row. Where a row is about another one, it has that one's ID too.
 */
const ID = "Monet ID";
const FILLED = "Monet fills this in. Changes made here are put back.";
const EDITABLE = "You can edit this. Monet picks it up within a few minutes.";

const text = (name: string, description = FILLED): Column => ({
  name,
  description,
  type: "singleLineText",
});
const day = (name: string): Column => ({
  name,
  description: FILLED,
  type: "date",
  options: { dateFormat: { name: "iso" } },
});
const choice = (name: string, choices: readonly string[]): Column => ({
  name,
  description: FILLED,
  type: "singleSelect",
  options: { choices: choices.map((one) => ({ name: label(one) })) },
});
const notes: Column = {
  name: "Notes",
  description: "For admins. Monet never reads or changes this.",
  type: "multilineText",
};

/** "awaiting_payment" reads "Awaiting payment". */
const label = (value: string) =>
  (value.charAt(0).toUpperCase() + value.slice(1)).replaceAll("_", " ");
const maybe = (value: string | null | undefined) => (value ? label(value) : null);

export const syncedTables: Record<string, Column[]> = {
  Teams: [text(ID), text("Team", EDITABLE), text("Sponsor"), notes, text("Sponsor ID")],
  Seats: [
    text(ID),
    text("Person"),
    text("Claude email"),
    text("Team"),
    choice("Status", claudeAccounts.status.enumValues),
    choice("Seat", claudeAccounts.seat.enumValues),
    text("Paid by"),
    { name: "Purpose", description: EDITABLE, type: "multilineText" },
    notes,
    text("Person ID"),
    text("Team ID"),
    text("Payer ID"),
  ],
  // Codes are unique, and people know bills by them.
  Bills: [
    text("Code"),
    text("Person"),
    text("Paid by"),
    choice("For", bills.kind.enumValues),
    choice("Seat", bills.seat.enumValues),
    {
      name: "Amount",
      description: FILLED,
      type: "currency",
      options: { precision: 2, symbol: "$" },
    },
    choice("Status", bills.status.enumValues),
    day("Billed on"),
    day("Renewal"),
    notes,
    text(ID),
    text("Seat ID"),
    text("Payer ID"),
  ],
};

type Edit = {
  column: string;
  longest: number;
  /** False when there is nothing to change, such as the purpose of a seat that ended. */
  open: boolean;
  save(scope: Scope, value: string): Promise<unknown>;
};
type Wanted = { id: string; fields: Fields; edit?: Edit };

/** Airtable drops spaces around text and line breaks inside it. */
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();
const payers = alias(people, "payers");

async function teamRows(db: Db): Promise<Wanted[]> {
  const rows = await db
    .select({ id: teams.id, name: teams.name, sponsorId: people.id, sponsor: people.name })
    .from(teams)
    .innerJoin(people, eq(people.id, teams.sponsorId))
    .orderBy(asc(teams.createdAt), asc(teams.id));
  return rows.map(({ id, name, sponsorId, sponsor }) => ({
    id,
    fields: { Team: oneLine(name), Sponsor: oneLine(sponsor), "Sponsor ID": sponsorId },
    edit: {
      column: "Team",
      longest: 100,
      open: true,
      async save(scope, after) {
        const [team] = await scope.tx.select().from(teams).where(eq(teams.id, id)).for("update");
        await scope.tx.update(teams).set({ name: after }).where(eq(teams.id, id));
        await audit(scope, {
          action: "team.rename",
          target: id,
          before: { name: team!.name },
          after: { name: after },
        });
      },
    },
  }));
}

async function seatRows(db: Db): Promise<Wanted[]> {
  // The latest team of each seat, so one that ended still says where it was.
  const rows = await db
    .selectDistinctOn([claudeAccounts.id], {
      account: claudeAccounts,
      membership: memberships,
      name: people.name,
      team: teams.name,
      payer: payers.name,
    })
    .from(claudeAccounts)
    .innerJoin(people, eq(people.id, claudeAccounts.personId))
    .leftJoin(memberships, eq(memberships.accountId, claudeAccounts.id))
    .leftJoin(teams, eq(teams.id, memberships.teamId))
    .leftJoin(payers, eq(payers.id, memberships.payerId))
    .orderBy(claudeAccounts.id, desc(isNull(memberships.endsAt)), desc(memberships.startsAt));
  return rows.map(({ account, membership, name, team, payer }) => ({
    id: account.id,
    fields: {
      Person: oneLine(name),
      "Claude email": account.claudeEmail,
      Team: team && oneLine(team),
      Status: label(account.status),
      Seat: maybe(account.seat ?? account.goalSeat),
      "Paid by": payer && oneLine(payer),
      Purpose: membership?.purpose?.trim() || null,
      "Person ID": account.personId,
      "Team ID": membership?.teamId ?? null,
      "Payer ID": membership?.payerId ?? null,
    },
    edit: {
      column: "Purpose",
      longest: 500,
      open: membership !== null && membership.endsAt === null,
      save: async (scope, purpose) =>
        savePurpose(scope, await lockAccount(scope, account.id), purpose),
    },
  }));
}

async function billRows(db: Db): Promise<Wanted[]> {
  const rows = await db
    .select({ bill: bills, name: people.name, payer: payers.name, renewsOn: cycles.renewsOn })
    .from(bills)
    .innerJoin(cycles, eq(cycles.id, bills.cycleId))
    .innerJoin(claudeAccounts, eq(claudeAccounts.id, bills.accountId))
    .innerJoin(people, eq(people.id, claudeAccounts.personId))
    .innerJoin(payers, eq(payers.id, bills.payerId))
    .orderBy(asc(bills.createdAt), asc(bills.code));
  return rows.map(({ bill, name, payer, renewsOn }) => ({
    id: bill.id,
    fields: {
      Code: bill.code,
      Person: oneLine(name),
      "Paid by": oneLine(payer),
      For: label(bill.kind),
      Seat: label(bill.seat),
      Amount: bill.amountCents / 100,
      Status: label(bill.status),
      "Billed on": bill.billedOn,
      Renewal: renewsOn,
      "Seat ID": bill.accountId,
      "Payer ID": bill.payerId,
    },
  }));
}

/** Any fixed number that no other lock in this database uses. */
const LOCK = 6_663_804;

export async function syncAirtable(db: Db, base: Base, today: string) {
  return db.transaction(async (lock) => {
    const [row] = await lock.execute<{ free: boolean }>(
      sql`select pg_try_advisory_xact_lock(${LOCK}) as free`,
    );
    if (!row?.free) return { busy: true };
    const done = { added: 0, changed: 0, edits: 0 };
    // Teams first, so a new team name reaches the seats in the same run.
    for (const [table, read] of [
      ["Teams", teamRows],
      ["Seats", seatRows],
      ["Bills", billRows],
    ] as const) {
      // Airtable is read first. That can take seconds, and Monet's side should be the fresh one.
      const found = await base.list(table);
      await syncTable(db, base, today, table, found, await read(db), done);
    }
    return done;
  });
}

async function syncTable(
  db: Db,
  base: Base,
  today: string,
  table: string,
  found: AirtableRow[],
  wanted: Wanted[],
  done: { added: number; changed: number; edits: number },
) {
  const there = new Map<unknown, AirtableRow>();
  // Someone can duplicate a row in Airtable. Only the oldest is Monet's.
  for (const row of found.toSorted((a, b) => a.createdTime.localeCompare(b.createdTime)))
    if (!there.has(row.fields[ID])) there.set(row.fields[ID], row);
  const before = new Map(
    (await db.select().from(airtableEdits)).map(({ id, value }) => [id, value]),
  );

  const create: Fields[] = [];
  const update: { id: string; fields: Fields }[] = [];
  const agreed: { id: string; value: string }[] = [];
  for (const { id, fields, edit } of wanted) {
    const row = there.get(id);
    if (edit) {
      const { column } = edit;
      const typed = row?.fields[column];
      const value = typeof typed === "string" ? typed.trim() : "";
      const mine = String(fields[column] ?? "");
      // An edit in Airtable wins over one in Monet since the last run. Clearing it is not an edit.
      const edited = value !== mine && value !== (before.get(id) ?? "");
      if (edited && edit.open && value !== "" && value.length <= edit.longest) {
        await db.transaction(async (tx) => {
          await edit.save({ ...jobScope(tx, today), via: "airtable" }, value);
          await remember(tx, [{ id, value }]);
        });
        fields[column] = typed as string;
        done.edits++;
      } else {
        if (value === mine) fields[column] = (typed as string | undefined) ?? null;
        if (mine !== (before.get(id) ?? "")) agreed.push({ id, value: mine });
      }
    }
    if (!row) {
      create.push({ ...fields, [ID]: id });
      continue;
    }
    const changed = Object.entries(fields).filter(
      ([name, value]) => (row.fields[name] ?? null) !== value,
    );
    if (changed.length > 0) update.push({ id: row.id, fields: Object.fromEntries(changed) });
  }
  await base.create(table, create);
  await base.update(table, update);
  // Only now. If Airtable had refused, the old text there must not look like someone's edit.
  await remember(db, agreed);
  done.added += create.length;
  done.changed += update.length;
}

async function remember(db: Pick<Db, "insert">, rows: { id: string; value: string }[]) {
  for (const row of rows)
    await db
      .insert(airtableEdits)
      .values(row)
      .onConflictDoUpdate({ target: airtableEdits.id, set: { value: row.value } });
}
