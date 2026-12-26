// The work admins do by hand in Claude, and the member list that checks it.
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, max, sql } from "drizzle-orm";
import { createHash } from "node:crypto";

import {
  findMismatch,
  givesSeat,
  isDone,
  parseMemberList,
  type ClaudeMember,
} from "~/lib/claude-list";
import { dayInNewYork } from "~/lib/format";
import type { Seat } from "~/lib/seats";
import { authorize } from "~/server/api/trpc";
import type { Db } from "~/server/db";
import { claudeAccounts, claudeMembers, csvImports, people, seatTasks } from "~/server/db/schema";
import { audit, inTransaction, lockAccount, refuse, type ActionContext, type Tx } from "./core";
import { addTask, holdsSeat, isUnknown, openTask, type Account } from "./seats";

type Task = typeof seatTasks.$inferSelect;

/** Any fixed number that no other lock in this database uses. */
const IMPORT_LOCK = 6_663_804;
const INSERT_SIZE = 500;

/** An admin says they did this in Claude. The next member list checks it. */
export function completeTask(ctx: ActionContext, input: { taskId: string; toSeat: Seat | null }) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer } = scope;
    authorize(viewer, "workQueue");
    const byId = eq(seatTasks.id, input.taskId);
    const [found] = await tx.select().from(seatTasks).where(byId);
    if (!found) return refuse("noSuchTask", "NOT_FOUND");
    const { account } = await lockAccount(scope, found.accountId);
    // Read again now that nobody else can change it.
    const [task = found] = await tx.select().from(seatTasks).where(byId);
    if (task.status !== "open") refuse("alreadyAnswered");
    // Someone paid for a bigger seat after this page loaded, so the admin did the old change.
    if (task.toSeat !== input.toSeat) refuse("taskChanged");
    await tx
      .update(seatTasks)
      .set({ status: "clicked", doneAt: new Date(), assigneeId: viewer.personId })
      .where(byId);
    await tx
      .update(claudeAccounts)
      .set(
        givesSeat(task.action)
          ? {
              seat: task.toSeat,
              goalSeat: null,
              ...(account.status === "queued" && { status: "invited" as const }),
            }
          : { seat: null },
      )
      .where(eq(claudeAccounts.id, account.id));
    await audit(scope, {
      action: "task.done",
      target: account.id,
      after: { action: task.action, toSeat: task.toSeat },
    });
    return { action: task.action };
  });
}

/** What an admin still has to do so that Claude matches Monet, starting from what Claude has now. */
function workLeft(action: Task["action"], want: Seat | null, row: ClaudeMember | undefined) {
  const has = row?.seat ?? null;
  if (!givesSeat(action))
    return { task: { action, fromSeat: has, toSeat: null }, account: { seat: has } };
  const status = !row ? "queued" : row.status === "active" ? "active" : "invited";
  return {
    task: {
      action: row ? ("change_seat" as const) : ("invite" as const),
      fromSeat: has,
      toSeat: want,
    },
    account: { seat: has, goalSeat: want, status: status as Account["status"] },
  };
}

const emailsOf = (rows: ClaudeMember[]) => new Map(rows.map((row) => [row.email, row]));

/** Works out what a list confirms and what it contradicts. Reads only. */
async function compareTasks(tx: Tx | Db, rows: ClaudeMember[], savedAt: Date) {
  const list = emailsOf(rows);
  const [accounts, tasks] = [
    await tx.select().from(claudeAccounts),
    await tx
      .select()
      .from(seatTasks)
      .where(inArray(seatTasks.status, ["open", "clicked"]))
      .orderBy(asc(seatTasks.doneAt)),
  ];
  const byAccount = Map.groupBy(tasks, (task) => task.accountId);
  const verified: string[] = [];
  const reopen: { task: Task; account: Account; row: ClaudeMember | undefined }[] = [];
  const joined: string[] = [];
  for (const account of accounts) {
    const row = list.get(account.claudeEmail);
    const mine = byAccount.get(account.id) ?? [];
    const latest = mine.at(-1);
    // Work that is waiting, or was done after the file was saved, cannot be in it.
    const canJudge =
      latest &&
      mine.every((task) => task.status === "clicked") &&
      latest.doneAt! <= savedAt &&
      givesSeat(latest.action) === holdsSeat(account) &&
      account.status !== "awaiting_payment";
    if (canJudge && !isDone(latest, row)) {
      reopen.push({ task: latest, account, row });
      continue;
    }
    // Only the last change can still be seen in Claude, so it speaks for the ones before it.
    if (canJudge) verified.push(...mine.map((task) => task.id));
    if (account.status === "invited" && row?.status === "active") joined.push(account.id);
  }
  return { verified, reopen, joined };
}

export type MemberList = { csv: string; savedAt: Date };

async function readList(tx: Tx | Db, input: MemberList) {
  const { members, error } = parseMemberList(input.csv);
  if (error !== undefined) throw new TRPCError({ code: "CONFLICT", message: error });
  // A computer's clock can be ahead of the server's.
  const savedAt = new Date(Math.min(input.savedAt.getTime(), Date.now()));
  const [last] = await tx.select({ savedAt: max(csvImports.savedAt) }).from(csvImports);
  if (last?.savedAt && savedAt < last.savedAt) refuse("olderList");
  return { members, savedAt };
}

/** What importing this file would do. Changes nothing. */
export async function checkList(ctx: ActionContext, input: MemberList) {
  authorize(ctx.viewer, "importCsv");
  const { members, savedAt } = await readList(ctx.db, input);
  const { verified, reopen, joined } = await compareTasks(ctx.db, members, savedAt);
  const accounts = await ctx.db.select({ email: claudeAccounts.claudeEmail }).from(claudeAccounts);
  const known = new Set(accounts.map((account) => account.email));
  const count = (test: (member: ClaudeMember) => boolean) => members.filter(test).length;
  return {
    savedOn: dayInNewYork(savedAt),
    people: members.length,
    standard: count((member) => member.seat === "standard"),
    premium: count((member) => member.seat === "premium"),
    none: count((member) => member.seat === null),
    verified: verified.length,
    reopened: reopen.length,
    joined: joined.length,
    unknown: count((member) => member.seat !== null && !known.has(member.email)),
  };
}

export function importList(ctx: ActionContext, input: MemberList) {
  return inTransaction(ctx, async (scope) => {
    const { tx, viewer, today } = scope;
    authorize(viewer, "importCsv");
    await tx.execute(sql`select pg_advisory_xact_lock(${IMPORT_LOCK})`);
    const { members, savedAt } = await readList(tx, input);
    // Every seat stays as it is while the list is compared, in the order the daily job uses.
    await tx
      .select({ id: claudeAccounts.id })
      .from(claudeAccounts)
      .orderBy(asc(claudeAccounts.id))
      .for("update");
    const { verified, reopen, joined } = await compareTasks(tx, members, savedAt);

    if (verified.length > 0)
      await tx.update(seatTasks).set({ status: "verified" }).where(inArray(seatTasks.id, verified));
    if (joined.length > 0)
      await tx
        .update(claudeAccounts)
        .set({ status: "active" })
        .where(inArray(claudeAccounts.id, joined));
    for (const { task, account, row } of reopen) {
      const left = workLeft(task.action, task.toSeat, row);
      await tx
        .update(seatTasks)
        .set({ ...left.task, status: "open", doneAt: null, assigneeId: null, reopenedOn: today })
        .where(eq(seatTasks.id, task.id));
      await tx.update(claudeAccounts).set(left.account).where(eq(claudeAccounts.id, account.id));
      await audit(scope, {
        action: "task.reopen",
        target: account.id,
        before: { action: task.action, toSeat: task.toSeat, doneBy: task.assigneeId },
        after: left.task,
      });
    }

    await tx.delete(claudeMembers);
    for (let i = 0; i < members.length; i += INSERT_SIZE)
      await tx.insert(claudeMembers).values(members.slice(i, i + INSERT_SIZE));
    await tx
      .update(claudeAccounts)
      .set({ lastSeenInCsvAt: savedAt })
      .where(
        inArray(
          claudeAccounts.claudeEmail,
          tx.select({ email: claudeMembers.email }).from(claudeMembers),
        ),
      );
    const [row] = await tx
      .insert(csvImports)
      .values({
        uploadedById: viewer.personId,
        rowCount: members.length,
        sha256: createHash("sha256").update(input.csv).digest("hex"),
        savedAt,
      })
      .returning();
    const result = {
      people: members.length,
      verified: verified.length,
      reopened: reopen.length,
      joined: joined.length,
    };
    await audit(scope, { action: "list.import", target: row!.id, after: result });
    return result;
  });
}

/** Everyone whose seat in Claude is not what Monet expects, going by the last imported list. */
export async function readMismatches(db: Tx | Db) {
  const [last] = await db.select().from(csvImports).orderBy(desc(csvImports.createdAt)).limit(1);
  if (!last) return { listOn: null, mismatches: [], unknown: [] };
  const [rows, accounts, busy, unknown] = await Promise.all([
    db.select().from(claudeMembers),
    db
      .select({ account: claudeAccounts, name: people.name })
      .from(claudeAccounts)
      .innerJoin(people, eq(people.id, claudeAccounts.personId))
      .orderBy(asc(people.name)),
    db
      .select({ id: seatTasks.accountId })
      .from(seatTasks)
      .where(inArray(seatTasks.status, ["open", "clicked"])),
    db
      .select()
      .from(claudeMembers)
      .where(isUnknown(db))
      .orderBy(asc(claudeMembers.name), asc(claudeMembers.email)),
  ]);
  const list = emailsOf(rows);
  const skip = new Set(busy.map((task) => task.id));
  return {
    listOn: dayInNewYork(last.savedAt),
    mismatches: accounts.flatMap(({ account, name }) => {
      const found = !skip.has(account.id) && findMismatch(account, list.get(account.claudeEmail));
      return found ? [{ ...found, id: account.id, name, email: account.claudeEmail }] : [];
    }),
    unknown,
  };
}

/** Asks an admin to make Claude match Monet for one person. */
export function queueFix(ctx: ActionContext, input: { accountId: string }) {
  return inTransaction(ctx, async (scope) => {
    const { tx, today } = scope;
    authorize(ctx.viewer, "workQueue");
    const { account } = await lockAccount(scope, input.accountId);
    const [row] = await tx
      .select()
      .from(claudeMembers)
      .where(eq(claudeMembers.email, account.claudeEmail));
    const unchecked = await tx.$count(
      seatTasks,
      and(eq(seatTasks.accountId, account.id), eq(seatTasks.status, "clicked")),
    );
    const found = findMismatch(account, row);
    if (!found || found.kind === "not_paid" || unchecked > 0 || (await openTask(tx, account.id)))
      return refuse("nothingToFix");
    const action = found.want ? "change_seat" : account.status === "removed" ? "remove" : "suspend";
    const left = workLeft(action, found.want, row);
    await addTask(scope, { accountId: account.id, ...left.task, dueOn: today });
    await tx.update(claudeAccounts).set(left.account).where(eq(claudeAccounts.id, account.id));
    await audit(scope, { action: "task.add", target: account.id, before: found, after: left.task });
    return { action: left.task.action };
  });
}
