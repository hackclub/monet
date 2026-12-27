// What Monet needs from Slack. Only a pretend version exists until cutover is approved.
import { and, asc, eq, isNull, sql } from "drizzle-orm";

import { copy } from "~/lib/copy";
import type { Db } from "~/server/db";
import { outbox, people } from "~/server/db/schema";

export interface Slack {
  /** Whether messages reach anyone. Only then is one written down as sent. */
  live: boolean;
  sendDirectMessage(message: { slackId: string; text: string }): Promise<void>;
}

/** Accepts every message and shows it to nobody. */
export class PretendSlack implements Slack {
  live = false;
  messages: { slackId: string; text: string }[] = [];
  async sendDirectMessage(message: { slackId: string; text: string }) {
    this.messages.push(message);
  }
}

export type Notice = {
  notice?: string;
  code?: string;
  cents?: number;
  count?: number;
  name?: string;
};
/** The words for one message, with a link to the page where it can be dealt with. */
export function messageText(payload: Notice, origin: string) {
  const write = copy.slack[payload.notice as keyof typeof copy.slack];
  if (!write) return null;
  const { text, path } = write(payload);
  return `${text}\n${origin}${path}`;
}

/** Hands each new message to Slack once. */
export async function deliverMessages(db: Db, slack: Slack, origin: string) {
  const waiting = await db
    .select({ id: outbox.id })
    .from(outbox)
    // Messages from the dry run must never go out later, so live sending skips them.
    .where(
      and(
        eq(outbox.channel, "slack"),
        isNull(outbox.handledAt),
        slack.live ? eq(outbox.dryRun, false) : undefined,
      ),
    )
    .orderBy(asc(outbox.createdAt));
  const done = { messages: 0, noSlack: 0 };
  for (const { id } of waiting) {
    // Marked before it is sent. After a crash, a lost reminder beats a repeated one.
    const [row] = await db
      .update(outbox)
      .set({ handledAt: new Date() })
      .where(and(eq(outbox.id, id), isNull(outbox.handledAt)))
      .returning();
    if (!row) continue;
    const [person] = await db
      .select({ slackId: people.slackId })
      .from(people)
      .where(sql`${people.id} = ${(row.payload as { to?: string }).to ?? ""}`);
    const text = messageText(row.payload as Notice, origin);
    const fail = (error: string) => db.update(outbox).set({ error }).where(eq(outbox.id, id));
    if (!person?.slackId || !text) {
      await fail(text ? "no_slack_account" : "no_words");
      done.noSlack++;
      continue;
    }
    try {
      await slack.sendDirectMessage({ slackId: person.slackId, text });
      if (slack.live) await db.update(outbox).set({ sentAt: new Date() }).where(eq(outbox.id, id));
      done.messages++;
    } catch (error) {
      await fail(error instanceof Error ? error.name : "error");
    }
  }
  return done;
}
