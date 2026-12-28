// Importing teams, and comparing a trial month with the current bot. Everyone here is invented.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { and, eq, isNull } from "drizzle-orm";

import { copy } from "../src/lib/copy";
import { writeCsv } from "../src/lib/csv";
import {
  botMonth,
  compareLedger,
  parseMoney,
  parsePayments,
  type Payment,
} from "../src/lib/ledger-check";
import type { Role } from "../src/lib/roles";
import { parseTeams } from "../src/lib/teams-file";
import { runDailyBilling } from "../src/server/actions/daily";
import { createCaller } from "../src/server/api/root";
import type { Viewer } from "../src/server/api/trpc";
import type { Db } from "../src/server/db";
import {
  auditLog,
  bills,
  claudeAccounts,
  claudeMembers,
  memberships,
  people,
  teams,
  user,
} from "../src/server/db/schema";
import { createDatabase } from "./database";

const TEAMS = "Claude email,Sponsor email,Paid by,Team,Purpose";
const PAYMENTS = "person,Month,date of payment,txn,payment-id-confirmation";
const MONEY = "date,memo,amount_cents";
const file = (header: string, ...rows: string[]) => [header, ...rows].join("\n");

describe("reading the files", () => {
  test("teams: anything unclear refuses the file, and says where", () => {
    const text = copy.teamsFile;
    const error = (...rows: string[]) => parseTeams(file(TEAMS, ...rows)).error;
    expect(error("a@x.org,b@x.org,,,")).toBe(text.value(2, "Paid by", text.payer));
    expect(error("a@x.org,Bea,Member,,")).toBe(text.value(2, "Sponsor email", text.email));
    expect(error("a@x.org,,,,", "A@x.org,,,,")).toBe(text.twice(3));
    expect(error(`a@x.org,,,${"x".repeat(101)},`)).toBe(text.long(2, "Team"));
    expect(parseTeams(file(TEAMS, "A@x.org,B@x.org,sponsor,Tea,Art")).rows).toEqual([
      { email: "a@x.org", sponsor: "b@x.org", payer: "sponsor", team: "Tea", purpose: "Art" },
    ]);
  });

  test("text that looks like a formula is not one in the file Monet writes", () => {
    expect(writeCsv([["=1+1", 'say "hi"', "a,b"]])).toBe(' =1+1,"say ""hi""","a,b"\r\n');
  });

  test("payments: only the month asked for, and money: only what came in", () => {
    const month = botMonth("2027-01-26");
    expect(month).toBe("January 2027");
    const rows = ["a@x.org,January 2027,1/5/2027,txn_1,1111", "b@x.org,December 2026,,,2222"];
    expect(parsePayments(file(PAYMENTS, ...rows), month).rows).toEqual([
      { email: "a@x.org", code: "1111", paid: true, txn: "txn_1" },
    ]);
    expect(parsePayments(file(PAYMENTS, rows[1]!), month).error).toBe(copy.ledger.noMonth(month));
    expect(parsePayments(file(PAYMENTS, "Ann,January 2027,,,1"), month).error).toContain("Line 2");
    expect(
      parseMoney(file(MONEY, "2027-01-05,Transfer from Tea,800", "2027-01-06,Refund,-800")).rows,
    ).toEqual([{ on: "2027-01-05", memo: "Transfer from Tea", cents: 800 }]);
    expect(parseMoney(file(MONEY, "2027-01-05,Tea,8.00")).error).toContain("amount_cents");
  });
});

test("every way the two can disagree is listed once", () => {
  const bill = (name: string, cents = 800) => ({ email: `${name}@x.org`, name, cents });
  const payment = (name: string, code: string, txn = ""): Payment => ({
    email: `${name}@x.org`,
    code,
    paid: txn !== "",
    txn,
  });
  const { differences, agreed, totals } = compareLedger(
    [bill("a"), bill("b", 4000), bill("late"), bill("free"), bill("odd", 4000)],
    [
      payment("a", "1", "t1"),
      payment("b", "2", "t1"),
      payment("late", "3"),
      payment("odd", "4", "t2"),
      payment("gone", "5", "t3"),
    ],
    [
      { on: "2027-01-05", memo: "Transfer from Tea", cents: 4800 },
      { on: "2027-01-06", memo: "Transfer from Odd", cents: 800 },
    ],
  );
  expect(differences.map(({ kind, who, cents }) => [kind, who, cents])).toEqual([
    ["not_paid", "late", 800],
    ["no_record", "free", 800],
    ["no_bill", "gone@x.org", null],
    ["not_in_ledger", "odd", 4000],
    ["unexplained", "Transfer from Odd", 800],
  ]);
  expect(agreed).toBe(3);
  expect(totals).toEqual({ monet: 10_400, paid: 8800, ledger: 5600 });
});

describe("with a database", () => {
  let database: Awaited<ReturnType<typeof createDatabase>>;
  let db: Db;
  let admin: Viewer;
  beforeAll(async () => {
    database = await createDatabase("trial");
    db = database.db;
  });
  afterAll(() => database?.drop());
  beforeEach(async () => {
    await database.truncate();
    admin = await person("Admin", "operator");
    await db.insert(claudeMembers).values(
      (["ann", "bo", "cy"] as const).map((name) => ({
        email: `${name}@x.org`,
        name,
        role: "User",
        status: "active" as const,
        seat: name === "cy" ? ("premium" as const) : ("standard" as const),
      })),
    );
  });

  async function person(name: string, role: Role): Promise<Viewer> {
    const hcaId = `hca-${name}`;
    const [row] = await db.insert(people).values({ name, role, hcaId }).returning();
    return { id: name, personId: row!.id, name, role };
  }
  const as = (viewer: Viewer, today = "2027-01-08") =>
    createCaller({ db, viewer, today, via: "web" });
  const importTeams = (...rows: string[]) =>
    as(admin).admin.importTeams({ csv: file(TEAMS, ...rows) });
  /** Who is on which sponsor's team, and who pays. */
  async function current() {
    const names = new Map((await db.select().from(people)).map((row) => [row.id, row.name]));
    const rows = await db
      .select()
      .from(memberships)
      .innerJoin(teams, eq(teams.id, memberships.teamId))
      .innerJoin(claudeAccounts, eq(claudeAccounts.id, memberships.accountId))
      .where(isNull(memberships.endsAt))
      .orderBy(claudeAccounts.claudeEmail);
    return rows.map((row) => [
      row.claude_accounts.claudeEmail.split("@")[0]!,
      names.get(row.teams.sponsorId)!,
      names.get(row.memberships.payerId)!,
    ]);
  }

  test("only admins may use any of it", async () => {
    const { admin: actions } = as(await person("Sponsor", "sponsor"));
    const exports = { payments: "", money: "" };
    for (const attempt of [
      () => actions.importTeams({ csv: "" }),
      () => actions.checkTeams({ csv: "" }),
      () => actions.teamsFile(),
      () => actions.checkLedger(exports),
      () => actions.markTrialPaid(exports),
    ])
      await expect(attempt()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  test("a file puts people on teams, and importing it again changes nothing", async () => {
    const rows = [
      "bo@x.org,ann@x.org,Sponsor,Tea,Art",
      "cy@x.org,ann@x.org,Member,,",
      "gone@x.org,ann@x.org,Member,,",
      "x@x.org,stranger@x.org,Member,,",
      "y@x.org,,,,",
    ];
    const expected = {
      added: 3,
      changed: 0,
      same: 0,
      teams: 1,
      blank: 1,
      noSeat: ["gone@x.org"],
      noSponsor: ["x@x.org"],
    };
    expect(await as(admin).admin.checkTeams({ csv: file(TEAMS, ...rows) })).toEqual(expected);
    // Checking leaves nothing behind.
    expect(await Promise.all([db.$count(teams), db.$count(auditLog)])).toEqual([0, 0]);

    expect(await importTeams(...rows)).toEqual(expected);
    expect(await current()).toEqual([
      ["ann", "ann", "ann"],
      ["bo", "ann", "ann"],
      ["cy", "ann", "cy"],
    ]);
    expect((await db.select().from(teams))[0]).toMatchObject({ name: "Tea" });
    expect(await importTeams(...rows)).toMatchObject({ added: 0, changed: 0, same: 2, teams: 0 });

    // The file Monet offers says the same, so it can be changed and imported.
    const { csv } = await as(admin).admin.teamsFile();
    expect(await importTeams(...csv.trim().split("\r\n").slice(1).map(withoutName))).toMatchObject({
      added: 0,
      changed: 0,
      same: 3,
    });
  });
  const withoutName = (row: string) => row.split(",").slice(1).join(",");

  test("a later file moves people and changes who pays, with their open bill", async () => {
    await importTeams("bo@x.org,ann@x.org,Sponsor,,", "cy@x.org,ann@x.org,Sponsor,,");
    await runDailyBilling(db, "2027-01-12");
    const dee = await person("Dee", "sponsor");
    // Dee has no seat, so only the email they sign in with is known.
    await db.insert(user).values({
      id: "dee",
      name: "Dee",
      email: "dee@x.org",
      emailVerified: true,
      personId: dee.personId,
    });
    expect(
      await importTeams("bo@x.org,ann@x.org,Member,,", "cy@x.org,dee@x.org,Sponsor,,Maps"),
    ).toMatchObject({ changed: 2, teams: 1 });
    expect(await current()).toEqual([
      ["ann", "ann", "ann"],
      ["bo", "ann", "bo"],
      ["cy", "Dee", "Dee"],
    ]);
    const open = await db.select().from(bills).where(eq(bills.payerId, dee.personId));
    expect(open).toMatchObject([{ amountCents: 4000, status: "open" }]);
  });

  test("a sponsor who was imported gets their team and bills with their setup link", async () => {
    await importTeams("bo@x.org,ann@x.org,Sponsor,,");
    await runDailyBilling(db, "2027-01-12");
    const [account] = await db
      .select()
      .from(claudeAccounts)
      .where(eq(claudeAccounts.claudeEmail, "ann@x.org"));
    const link = async () =>
      (await as(admin).setup.makeLink({ accountId: account!.id })).path.replace("/join/", "");
    const real = await person("Ann Real", "sponsor");
    await as(real).setup.claim({ token: await link() });
    expect(await current()).toEqual([
      ["ann", "Ann Real", "Ann Real"],
      ["bo", "Ann Real", "Ann Real"],
    ]);
    expect(await db.$count(bills, eq(bills.payerId, real.personId))).toBe(2);
  });

  test("a sponsor who already made a team takes the imported people into it", async () => {
    await importTeams("bo@x.org,ann@x.org,Sponsor,,");
    const real = await person("Ann Real", "sponsor");
    await db.insert(teams).values({ sponsorId: real.personId, name: "Mine" });
    const [account] = await db
      .select()
      .from(claudeAccounts)
      .where(eq(claudeAccounts.claudeEmail, "ann@x.org"));
    const { path } = await as(admin).setup.makeLink({ accountId: account!.id });
    await as(real).setup.claim({ token: path.replace("/join/", "") });
    expect((await as(real).pages.team()).seats.map((seat) => seat.team.name)).toEqual([
      "Mine",
      "Mine",
    ]);
  });

  test("whoever paid the bot is marked as paid once, and only they keep their seat", async () => {
    await importTeams("bo@x.org,ann@x.org,Member,,", "cy@x.org,ann@x.org,Member,,");
    await runDailyBilling(db, "2027-01-12");
    const exports = {
      payments: file(
        PAYMENTS,
        "ann@x.org,January 2027,1/5/2027,t1,1",
        "bo@x.org,January 2027,1/5/2027,t1,2",
        "cy@x.org,January 2027,,,3",
      ),
      money: file(MONEY, "2027-01-05,Transfer from Tea,1600"),
    };
    const { admin: actions } = as(admin, "2027-01-20");
    expect(await actions.checkLedger(exports)).toMatchObject({
      month: "January 2027",
      agreed: 2,
      toMark: 2,
      differences: [{ kind: "not_paid", who: "cy", cents: 4000 }],
      totals: { monet: 5600, paid: 1600, ledger: 1600 },
    });
    expect(await db.$count(bills, eq(bills.status, "paid"))).toBe(0);
    expect(await actions.markTrialPaid(exports)).toEqual({ count: 2 });
    expect(await actions.markTrialPaid(exports)).toEqual({ count: 0 });
    expect(await db.$count(auditLog, eq(auditLog.action, "trial.paid"))).toBe(2);

    for (const day of ["15", "17", "18", "20", "26"]) await runDailyBilling(db, `2027-01-${day}`);
    const suspended = await db
      .select({ email: claudeAccounts.claudeEmail })
      .from(claudeAccounts)
      .where(and(eq(claudeAccounts.status, "suspended")));
    expect(suspended).toEqual([{ email: "cy@x.org" }]);
    // After the renewal, the check still looks back at January.
    expect(await as(admin, "2027-01-27").admin.checkLedger(exports)).toMatchObject({
      month: "January 2027",
      agreed: 2,
    });
  });

  test("nothing can be marked as paid once real money moves", async () => {
    const before = process.env.DRY_RUN;
    process.env.DRY_RUN = "false";
    try {
      await expect(as(admin).admin.markTrialPaid({ payments: "", money: "" })).rejects.toThrow(
        copy.errors.notInTrial,
      );
    } finally {
      if (before === undefined) delete process.env.DRY_RUN;
      else process.env.DRY_RUN = before;
    }
  });
});
