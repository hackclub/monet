// Migrations also run when the server starts. This is for running them by hand.
import { isolationProblems } from "../src/server/isolation";
import { migrateDatabase } from "../src/server/db/migrate";

const problems = isolationProblems(process.env);
if (!process.env.DATABASE_URL) problems.push("DATABASE_URL is missing");
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
await migrateDatabase(process.env.DATABASE_URL!);
console.log("The database is up to date.");
