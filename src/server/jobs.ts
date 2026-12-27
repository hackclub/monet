// What the scheduled commands do, in order.
import { eq, inArray, ne } from "drizzle-orm";

import { enqueue } from "./actions/core";
import { runDailyBilling } from "./actions/daily";
import { syncHcb } from "./actions/sync";
import type { Db } from "./db";
import { bills, monthlyDonations, people } from "./db/schema";
import { deliverEmails, type PeopleTable } from "./email";
import type { Hcb } from "./hcb/client";
import { deliverMessages, type Slack } from "./slack";

type Job = { db: Db; hcb: Hcb; slack: Slack; table: PeopleTable; origin: string; today: string };

export class DonationsUnreadError extends Error {
  override name = "DonationsUnreadError";
  override message =
    "Nobody was billed, because Monet could not see who has donated. An admin on the clearinghouse's team has to connect HCB on the Billing page.";
}

/** Every hour: see how transfers are going, count new donations, and hand over messages. */
export async function runSync({ db, hcb, slack, table, origin, today }: Job) {
  const synced = await syncHcb({ db, hcb, today });
  const messages = await deliverMessages(db, slack, origin);
  try {
    return { ...synced, ...messages, ...(await deliverEmails(db, table)) };
  } catch (error) {
    // Email only repeats what Slack says, so billing goes on. The next run tries again.
    console.error("Email: could not write to Airtable:", error instanceof Error ? error.name : "");
    return { ...synced, ...messages, emails: null };
  }
}

/** Every day. Donations are counted first, so nobody who gave one is charged or suspended. */
export async function runDaily(job: Job) {
  const { db, hcb, today } = job;
  const before = await syncHcb({ db, hcb, today, wait: true });
  if (before.donations === null) {
    const monthly = await db.$count(monthlyDonations, ne(monthlyDonations.status, "ended"));
    if (monthly + (await db.$count(bills, eq(bills.status, "open"))) > 0)
      await askAdminsToConnect(db, today);
    if (monthly > 0) {
      await deliverMessages(db, job.slack, job.origin);
      throw new DonationsUnreadError();
    }
  }
  const billing = await runDailyBilling(db, today);
  return { ...billing, before, after: await runSync(job) };
}

const askAdminsToConnect = (db: Db, today: string) =>
  db.transaction(async (tx) => {
    const admins = await tx
      .select({ id: people.id })
      .from(people)
      .where(inArray(people.role, ["operator", "owner"]));
    for (const { id } of admins)
      await enqueue(tx, {
        channel: "slack",
        key: `donations-unread:${id}:${today}`,
        payload: { to: id, notice: "donations_unread" },
      });
  });
