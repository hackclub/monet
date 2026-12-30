import { redirect } from "next/navigation";

import { Shell, type Waiting } from "~/components/shell";
import { atLeast } from "~/lib/roles";
import { getViewer } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  // Not awaited, so the page never waits for these numbers. Without them, the links still work.
  const waiting: Promise<Waiting> = atLeast(viewer.role, "operator")
    ? api.pages.waiting().then(
        ({ mcp, tasks, mismatches, moves, links, refunds }) => ({
          queue: tasks + mismatches + moves + links + refunds,
          mcpRequests: mcp,
        }),
        () => null,
      )
    : Promise.resolve(null);
  return (
    <Shell name={viewer.name} role={viewer.role} waiting={waiting}>
      {children}
    </Shell>
  );
}
