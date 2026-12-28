"use client";
import { Anchor, type AnchorKind } from "~/components/anchor";
import { GlideList } from "~/components/glide-list";
import { Card, Heading, Nothing, Page, PageHeader, RowText } from "~/components/page";
import { copy } from "~/lib/copy";
import { formatLongDay } from "~/lib/format";
import type { ActivityItem } from "~/server/views/pages";

const text = copy.activityPage;
function describe({ type, what, who, about }: ActivityItem) {
  if (type === "message") return text.message(about ?? "", text.messages[what] ?? what);
  return text.changes[what]?.(who ?? text.someone, about ?? "") ?? what;
}

/** What an entry is about, from the first word of its name. Anything else is about a person's seat. */
const SUBJECTS: Record<string, AnchorKind> = {
  billing: "renewal",
  bill: "bill",
  prices: "bill",
  invoice: "bill",
  plan: "plan",
  donation: "bill",
  refund: "refund",
  hcb: "organization",
  source: "organization",
  move: "transfer",
  mcp: "mcp",
};
const subject = ({ type, what }: ActivityItem): AnchorKind =>
  type === "message" ? "message" : (SUBJECTS[what.split(".")[0]!] ?? "seat");

export function ActivityView({ items }: { items: ActivityItem[] }) {
  const days = [...Map.groupBy(items, (item) => item.on)];
  return (
    <Page>
      <PageHeader title={copy.pages.activity.title} detail={copy.pages.activity.detail} />
      {days.length === 0 && <Nothing {...text.empty} />}
      {days.map(([day, list]) => (
        <section key={day} className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <Heading>
            <time dateTime={day} className="tabular-nums">
              {formatLongDay(day)}
            </time>
          </Heading>
          <Card className="p-1 sm:p-2">
            <GlideList items={list} itemKey={(item) => item.id}>
              {(item) => (
                <>
                  <Anchor kind={subject(item)} />
                  <RowText title={describe(item)}>
                    {item.text && <span>{item.text}</span>}
                    {!item.sent && <span>{text.notSent}</span>}
                  </RowText>
                </>
              )}
            </GlideList>
          </Card>
        </section>
      ))}
    </Page>
  );
}
