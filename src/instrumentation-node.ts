import { parseTemporaryRoles } from "~/lib/roles";
import { isolationProblems } from "~/server/isolation";
import { installOutboundGuard } from "~/server/outbound";

/** Runs once before the server takes requests. Stops the process if anything is unsafe or missing. */
export async function start() {
  const problems = isolationProblems(process.env);
  if (problems.length === 0) {
    try {
      const { env } = await import("~/env");
      parseTemporaryRoles(env.TEMPORARY_ROLES);
    } catch {
      // The env package has already printed which variables are wrong. Values are never printed.
      problems.push("Environment variables are missing or invalid. See .env.example");
    }
  }
  if (problems.length > 0) {
    console.error(`Monet refused to start:\n${problems.map((p) => `- ${p}`).join("\n")}`);
    process.exit(1);
  }
  installOutboundGuard();
}
