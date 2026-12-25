import { parseTemporaryRoles } from "~/lib/roles";
import { migrateDatabase } from "~/server/db/migrate";
import { isolationProblems } from "~/server/isolation";
import { installOutboundGuard } from "~/server/outbound";

function errorName(error: unknown) {
  if (error instanceof Error && "code" in error) return String(error.code);
  return error instanceof Error ? error.name : "unknown error";
}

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
  try {
    const { env } = await import("~/env");
    await migrateDatabase(env.DATABASE_URL);
  } catch (error) {
    // Only the name, because a full database error can include the connection address.
    console.error(`Monet could not update its database: ${errorName(error)}`);
    process.exit(1);
  }
}
