import { Shell } from "~/components/shell";
import type { Role } from "~/lib/roles";
import { getSession } from "~/server/auth";
import { api } from "~/trpc/server";

// The overview pages are open without signing in because they only hold sample data.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [{ viewer }, session] = await Promise.all([api.overview.get(), getSession()]);
  const account = session && { name: session.user.name, role: session.user.role as Role };
  return (
    <Shell viewerName={viewer.name} account={account}>
      {children}
    </Shell>
  );
}
