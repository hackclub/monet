// Finishing work in the queue, and Claude's member list. Everyone here is invented.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { and, eq, isNull } from "drizzle-orm";

import { findMismatch, isDone, parseMemberList, type ClaudeMember } from "../src/lib/claude-list";
import { copy } from "../src/lib/copy";
import type { Role } from "../src/lib/roles";
import type { Seat } from "../src/lib/seats";
import { inTransaction } from "../src/server/actions/core";
import { runDailyBilling } from "../src/server/actions/daily";
import { countTakenSeats, settleBill } from "../src/server/actions/seats";
import { createCaller } from "../src/server/api/root";
import type { Viewer } from "../src/server/api/trpc";
import type { Db } from "../src/server/db";
import {
  auditLog,
  bills,
  claudeAccounts,
  claudeMembers,
  csvImports,
  memberships,
  people,
  seatTasks,
} from "../src/server/db/schema";
import { createDatabase } from "./database";

const HEADER = "Name,Email,Role,Status,Seat Tier";
const TODAY = "2027-01-08";
const TIERS = { standard: "Standard", premium: "Nonprofit Premium", none: "Unassigned" };
type Row = [email: string, seat: keyof typeof TIERS, status?: "Active" | "Pending"];
const csvOf = (...rows: Row[]) =>
  `\uFEFF${[
    HEADER,
    ...rows.map(
      ([email, seat, status = "Active"]) =>
        `${email.split("@")[0]},${email},User,${status},${TIERS[seat]}`,
    ),
  ].join("\r\n")}\r\n`;

describe("reading the file", () => {
  const read = (body: string) => parseMemberList(`${HEADER}\r\n${body}`);

  test("reads every column, whatever the order, quotes and blank names", () => {
    const text =
      '\uFEFFEmail,Name,Seat Tier,Role,Status,New\r\nA.B@Example.com,"Quill, ""Ida""\nJr",Nonprofit Premium,Primary Owner,Active,x\r\nc@example.com,,Unassigned,User,Pending,\r\n\r\n';
    expect(parseMemberList(text)).toEqual({
      members: [
        {
          email: "a.b@example.com",
          name: 'Quill, "Ida"\nJr',
          role: "Primary Owner",
          status: "active",
          seat: "premium",
        },
        { email: "c@example.com", name: "", role: "User", status: "pending", seat: null },
      ],
    });
  });

  test("refuses anything it does not know, and says where", () => {
    const errors = { ...copy.csv, ...copy.memberList.errors };
    expect(parseMemberList("").error).toBe(errors.columns(HEADER.replaceAll(",", ", ")));
    expect(parseMemberList("Name,Email,Role,Status\na,a@b.co,User,Active").error).toBe(
      errors.columns("Seat Tier"),
    );
    expect(read("").error).toBe(errors.empty);
    expect(read("a,a@b.co,User,Active").error).toBe(errors.row(2));
    expect(read("a,a@b.co,User,Active,Max").error).toBe(errors.value(2, "Seat Tier"));
    expect(read("a,a@b.co,User,toString,Standard").error).toBe(errors.value(2, "Status"));
    expect(read("a,a@b.co,Boss,Active,Standard").error).toBe(errors.value(2, "Role"));
    expect(read("a,nobody,User,Active,Standard").error).toBe(errors.value(2, "Email"));
    const twice = '"a\nb",a@b.co,User,Active,Standard\nc,A@b.co,User,Active,Standard';
    expect(read(twice).error).toBe(errors.twice(4));
    expect(read('a,a@b.co,User,Active,Standard\n"b,b@b.co').error).toBe(errors.cutOff);
  });
});

test("what counts as done, and as a mismatch", () => {
  const row = (seat: Seat | null) => ({ seat }) as ClaudeMember;
  const done = (
    action: Parameters<typeof isDone>[0]["action"],
    ...rows: Parameters<typeof row>[]
  ) =>
    [undefined, ...rows.map((r) => row(...r))].map((r) =>
      isDone({ action, toSeat: "standard" }, r),
    );
  expect(done("invite", [null], ["standard"], ["premium"])).toEqual([false, false, true, false]);
  expect(done("change_seat", [null], ["standard"])).toEqual([false, false, true]);
  expect(done("suspend", [null], ["standard"])).toEqual([true, true, false]);
  expect(done("remove", [null], ["standard"])).toEqual([true, false, false]);

  const kind = (status: "active" | "removed" | "awaiting_payment" | "queued", has?: Seat | null) =>
    findMismatch({ status, seat: "standard" }, has === undefined ? undefined : row(has))?.kind;
  expect([kind("active"), kind("active", null), kind("active", "premium")]).toEqual([
    "missing",
    "wrong_seat",
    "wrong_seat",
  ]);
  expect([kind("active", "standard"), kind("removed", null), kind("queued")]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  expect([kind("removed", "standard"), kind("awaiting_payment", "standard")]).toEqual([
    "still_there",
    "not_paid",
  ]);
});

describe("with a database", () => {
  let database: Awaited<ReturnType<typeof createDatabase>>;
  let db: Db;
  let sponsor: Viewer;
  let admin: Viewer;

  beforeAll(async () => {
    database = await createDatabase("queue");
    db = database.db;
  });
  beforeEach(async () => {
    await database.truncate();
    await db.delete(claudeMembers);
    sponsor = await person("Sponsor", "sponsor");
    admin = await person("Admin", "operator");
  });
  afterAll(() => database?.drop());

  async function person(name: string, role: Role): Promise<Viewer> {
    const [row] = await db.insert(people).values({ name, role }).returning();
    return { id: name, personId: row!.id, name, role };
  }
  const as = (viewer: Viewer) => createCaller({ db, viewer, today: TODAY, via: "web" });
  const seatOf = async (id: string) =>
    (await db.select().from(claudeAccounts).where(eq(claudeAccounts.id, id)))[0]!;
  const tasksOf = (id: string) =>
    db.select().from(seatTasks).where(eq(seatTasks.accountId, id)).orderBy(seatTasks.createdAt);
  const membershipOf = async (id: string) =>
    (
      await db
        .select()
        .from(memberships)
        .where(and(eq(memberships.accountId, id), isNull(memberships.endsAt)))
    )[0]!;
  const importRows = (...rows: Row[]) =>
    as(admin).admin.importList({ csv: csvOf(...rows), savedAt: new Date() });

  async function pay(accountId: string) {
    const [open] = await db
      .select()
      .from(bills)
      .where(and(eq(bills.accountId, accountId), eq(bills.status, "open")));
    const context = { db, viewer: admin, today: TODAY, via: "web" as const };
    await inTransaction(context, (scope) => settleBill(scope, open!));
  }
  /** Paid for, so an admin has been asked to invite them. */
  async function invited(email: string, seat: Seat = "standard") {
    const input = { email, seat, payer: "sponsor", purpose: "Testing" } as const;
    const { accountId } = await as(sponsor).members.add(input);
    await pay(accountId);
    return accountId;
  }
  async function finish(accountId: string) {
    const task = (await tasksOf(accountId)).find((t) => t.status === "open")!;
    await as(admin).admin.completeTask({ taskId: task.id, toSeat: task.toSeat });
    return task.id;
  }

  test("only admins finish work or import, and a sponsor cannot adopt", async () => {
    const accountId = await invited("a@example.com");
    const [task] = await tasksOf(accountId);
    const { teamId } = await membershipOf(accountId);
    const list = { csv: csvOf(["a@example.com", "standard"]), savedAt: new Date() };
    const { admin: actions } = as(sponsor);
    for (const attempt of [
      () => actions.completeTask({ taskId: task!.id, toSeat: "standard" }),
      () => actions.checkList(list),
      () => actions.importList(list),
      () => actions.queueFix({ accountId }),
      () => actions.adoptMembers({ emails: ["a@example.com"], teamId, payer: "sponsor" }),
    ])
      await expect(attempt()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await db.$count(csvImports)).toBe(0);
  });

  test("an invite goes from paid to done, checked, and joined", async () => {
    const accountId = await invited("a@example.com");
    const taskId = await finish(accountId);
    expect(await seatOf(accountId)).toMatchObject({
      status: "invited",
      seat: "standard",
      goalSeat: null,
    });
    expect((await tasksOf(accountId))[0]).toMatchObject({
      status: "clicked",
      assigneeId: admin.personId,
    });
    await expect(as(admin).admin.completeTask({ taskId, toSeat: "standard" })).rejects.toThrow(
      copy.errors.alreadyAnswered,
    );

    expect(await importRows(["a@example.com", "standard", "Pending"])).toMatchObject({
      verified: 1,
      reopened: 0,
      joined: 0,
    });
    expect((await tasksOf(accountId))[0]!.status).toBe("verified");
    expect((await seatOf(accountId)).status).toBe("invited");
    expect(await importRows(["a@example.com", "standard"])).toMatchObject({ joined: 1 });
    expect((await seatOf(accountId)).status).toBe("active");
  });

  test("a finished invite Claude does not show goes back, and later passes", async () => {
    const accountId = await invited("a@example.com");
    const taskId = await finish(accountId);
    const list = { csv: csvOf(["b@example.com", "standard"]), savedAt: new Date() };
    expect(await as(admin).admin.checkList(list)).toMatchObject({ reopened: 1, unknown: 1 });
    // Checking changes nothing.
    expect((await tasksOf(accountId))[0]!.status).toBe("clicked");

    await as(admin).admin.importList(list);
    expect(await tasksOf(accountId)).toMatchObject([
      { id: taskId, status: "open", action: "invite", assigneeId: null, reopenedOn: TODAY },
    ]);
    expect(await seatOf(accountId)).toMatchObject({
      status: "queued",
      seat: null,
      goalSeat: "standard",
    });
    expect((await as(admin).pages.queue()).tasks[0]).toMatchObject({ reopened: true });

    // They were invited, but with the wrong seat. That is a change now, not an invite.
    await finish(accountId);
    await importRows(["a@example.com", "premium"]);
    expect((await tasksOf(accountId))[0]).toMatchObject({
      action: "change_seat",
      fromSeat: "premium",
      toSeat: "standard",
    });
    expect(await seatOf(accountId)).toMatchObject({ status: "active", seat: "premium" });
    await finish(accountId);
    expect(await importRows(["a@example.com", "standard"])).toMatchObject({ verified: 1 });
    expect(await seatOf(accountId)).toMatchObject({ seat: "standard", goalSeat: null });
  });

  test("work finished after the file was saved is not judged by it", async () => {
    const savedAt = new Date(Date.now() - 60_000);
    const accountId = await invited("a@example.com");
    await finish(accountId);
    const csv = csvOf(["b@example.com", "none"]);
    expect(await as(admin).admin.importList({ csv, savedAt })).toMatchObject({ reopened: 0 });
    expect((await tasksOf(accountId))[0]!.status).toBe("clicked");
    const page = await as(admin).pages.queue();
    expect(page).toMatchObject({ toCheck: 1, mismatches: [], unknown: [] });
    // An older file would undo what the newer one said.
    const older = new Date(savedAt.getTime() - 1);
    await expect(as(admin).admin.importList({ csv, savedAt: older })).rejects.toThrow(
      copy.errors.olderList,
    );
  });

  test("a seat that changed while the admin worked is not marked as done", async () => {
    const accountId = await invited("a@example.com");
    const [task] = await tasksOf(accountId);
    await as(sponsor).members.changeSeat({ accountId, seat: "premium" });
    await pay(accountId);
    const { completeTask } = as(admin).admin;
    await expect(completeTask({ taskId: task!.id, toSeat: "standard" })).rejects.toThrow(
      copy.errors.taskChanged,
    );
    await completeTask({ taskId: task!.id, toSeat: "premium" });
    expect((await seatOf(accountId)).seat).toBe("premium");
  });

  test("someone leaving holds their seat until it is done, and again if Claude disagrees", async () => {
    const accountId = await invited("a@example.com");
    await finish(accountId);
    await importRows(["a@example.com", "standard"]);
    await as(sponsor).members.end({ accountId, how: "remove" });
    expect(await countTakenSeats(db)).toBe(1);
    await finish(accountId);
    expect(await countTakenSeats(db)).toBe(0);
    expect((await as(admin).pages.queue()).mismatches).toEqual([]);

    await importRows(["a@example.com", "standard"]);
    expect((await tasksOf(accountId)).at(-1)).toMatchObject({ action: "remove", status: "open" });
    expect(await seatOf(accountId)).toMatchObject({ status: "removed", seat: "standard" });
    expect(await countTakenSeats(db)).toBe(1);
    await finish(accountId);
    expect(await importRows(["b@example.com", "none"])).toMatchObject({ verified: 1 });
  });

  test("two finished changes are both settled by the last one", async () => {
    const accountId = await invited("a@example.com");
    await finish(accountId);
    await as(sponsor).members.end({ accountId, how: "suspend" });
    await finish(accountId);
    expect(await importRows(["a@example.com", "none"])).toMatchObject({ verified: 2, reopened: 0 });
  });

  test("mismatches are listed, and one can be put in the queue once", async () => {
    const accountId = await invited("a@example.com");
    await finish(accountId);
    await importRows(["a@example.com", "standard"]);
    await importRows(["a@example.com", "premium"]);
    const { admin: actions, pages } = as(admin);
    expect((await pages.queue()).mismatches).toMatchObject([
      { id: accountId, kind: "wrong_seat", want: "standard", has: "premium" },
    ]);
    // Nobody's seat or bill changes just because Claude differs.
    expect(await seatOf(accountId)).toMatchObject({ seat: "standard", status: "active" });
    await actions.queueFix({ accountId });
    expect((await tasksOf(accountId)).at(-1)).toMatchObject({
      action: "change_seat",
      fromSeat: "premium",
      toSeat: "standard",
    });
    expect((await pages.queue()).mismatches).toEqual([]);
    await expect(actions.queueFix({ accountId })).rejects.toThrow(copy.errors.nothingToFix);
    await finish(accountId);
    await importRows(["b@example.com", "none"]);
    // The change is gone because they are not in Claude at all.
    expect((await tasksOf(accountId)).at(-1)).toMatchObject({ action: "invite", status: "open" });
  });

  test("people Claude has and Monet does not count toward 150, and can be put on a team", async () => {
    await invited("a@example.com");
    const { teamId } = await membershipOf((await db.select().from(claudeAccounts))[0]!.id);
    await importRows(
      ["b@example.com", "premium"],
      ["c@example.com", "standard", "Pending"],
      ["d@example.com", "none"],
    );
    expect(await countTakenSeats(db)).toBe(3);
    const { admin: actions, pages, members } = as(admin);
    expect((await pages.queue()).unknown.map((p) => p.email)).toEqual([
      "b@example.com",
      "c@example.com",
    ]);
    const adopt = (emails: string[]) =>
      actions.adoptMembers({ emails, teamId, payer: "sponsor" as const });
    await expect(adopt(["b@example.com", "d@example.com"])).rejects.toThrow(
      copy.errors.alreadyAdopted,
    );
    expect(await adopt(["b@example.com", "c@example.com"])).toEqual({ count: 2 });
    expect(await countTakenSeats(db)).toBe(3);
    const { seats } = await pages.members();
    const b = seats.find((s) => s.email === "b@example.com")!;
    expect(b).toMatchObject({ status: "active", seat: "premium", purpose: null, name: "b" });
    expect(seats.find((s) => s.email === "c@example.com")!.status).toBe("invited");
    expect(await db.$count(bills, eq(bills.accountId, b.id))).toBe(0);

    // The sponsor says what for, and the next renewal is billed like anyone else's.
    const stranger = as(await person("Stranger", "sponsor"));
    const words = { accountId: b.id, purpose: " Maps " };
    await expect(stranger.members.setPurpose(words)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(members.setPurpose({ ...words, purpose: " " })).rejects.toThrow(
      copy.errors.noPurpose,
    );
    await as(sponsor).members.setPurpose(words);
    expect((await membershipOf(b.id)).purpose).toBe("Maps");
    await runDailyBilling(db, "2027-01-12");
    const renewal = await db.select().from(bills).where(eq(bills.accountId, b.id));
    expect(renewal).toMatchObject([
      { kind: "renewal", amountCents: 4000, payerId: sponsor.personId },
    ]);
  });

  test("a sponsor who adds someone Claude already has pays only for a bigger seat", async () => {
    await importRows(
      ["b@example.com", "standard"],
      ["c@example.com", "premium"],
      ["me@example.com", "standard"],
    );
    const { members } = as(sponsor);
    const add = { seat: "standard", payer: "sponsor" } as const;
    await expect(members.add({ ...add, email: "b@example.com" })).rejects.toThrow(
      copy.errors.noPurpose,
    );
    const same = await members.add({ ...add, email: "B@example.com", purpose: "Maps" });
    expect(same).toMatchObject({ code: null, cents: 0, had: "standard" });
    expect(await tasksOf(same.accountId)).toEqual([]);

    // Asking for a smaller one waits for renewal, as it does for anyone.
    const less = await members.add({ ...add, email: "c@example.com", purpose: "Maps" });
    expect(await seatOf(less.accountId)).toMatchObject({
      seat: "premium",
      renewalSeat: "standard",
    });

    const mine = { ...add, email: "me@example.com", seat: "premium", self: true } as const;
    const own = await members.add(mine);
    // (4000 - 800) × 17 ÷ 31
    expect(own).toMatchObject({ cents: 1755, had: "standard" });
    expect((await seatOf(own.accountId)).personId).toBe(sponsor.personId);
    expect(await countTakenSeats(db)).toBe(3);
  });

  test("two people adding the same person at once: one gets them", async () => {
    await importRows(["b@example.com", "standard"]);
    const other = await person("Other", "sponsor");
    const input = { email: "b@example.com", seat: "standard", payer: "sponsor", purpose: "x" };
    const results = await Promise.allSettled(
      [sponsor, other].map((who) => as(who).members.add(input as never)),
    );
    expect(results.map((r) => r.status).toSorted()).toEqual(["fulfilled", "rejected"]);
  });

  test("a file it cannot read changes nothing", async () => {
    await importRows(["b@example.com", "standard"]);
    const csv = `${csvOf(["c@example.com", "standard"])}d,d@example.com,User,Active,Max\r\n`;
    await expect(as(admin).admin.importList({ csv, savedAt: new Date() })).rejects.toThrow(
      "Line 3",
    );
    expect((await db.select().from(claudeMembers)).map((m) => m.email)).toEqual(["b@example.com"]);
    const logged = await db.select().from(auditLog).where(eq(auditLog.action, "list.import"));
    expect(logged).toHaveLength(1);
  });
});
