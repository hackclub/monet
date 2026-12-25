import { redirect } from "next/navigation";

import { Shell } from "~/components/shell";
import { getViewer } from "~/server/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  return (
    <Shell name={viewer.name} role={viewer.role}>
      {children}
    </Shell>
  );
}
