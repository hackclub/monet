"use client";
import { Empty } from "@cloudflare/kumo";

import { GlideList } from "~/components/glide-list";
import { Page, PageHeader, RowText } from "~/components/page";
import { copy } from "~/lib/copy";
import { formatLongDay } from "~/lib/format";
import type { ActivityItem } from "~/server/views/pages";

const text = copy.activityPage;
function describe({ type, what, who, about }: ActivityItem) {
  if (type === "message") return text.message(about ?? "", text.messages[what] ?? what);
  return text.changes[what]?.(who ?? text.someone, about ?? "") ?? what;
}

export function ActivityView({ items }: { items: ActivityItem[] }) {
  const days = [...Map.groupBy(items, (item) => item.on)];
  return (
    <Page>
      <PageHeader title={copy.pages.activity.title} />
      {days.length === 0 && <Empty className="enter" {...text.empty} />}
      {days.map(([day, list], i) => (
        <section
          key={day}
          className="enter grid gap-2"
          style={{ "--i": Math.min(i + 1, 6) } as React.CSSProperties}
        >
          <h2 className="px-4 text-kumo-subtle">
            <time dateTime={day}>{formatLongDay(day)}</time>
          </h2>
          <GlideList items={list} itemKey={(item) => item.id}>
            {(item) => (
              <RowText title={describe(item)}>
                {item.text && <span>{item.text}</span>}
                {!item.sent && <span>{text.notSent}</span>}
              </RowText>
            )}
          </GlideList>
        </section>
      ))}
    </Page>
  );
}
