// The file an admin fills in to say who sponsors and who pays for each seat. Monet made up this
// format. Nothing here has side effects.
import { copy } from "~/lib/copy";
import { readCsv, writeCsv } from "~/lib/csv";

const COLUMNS = ["Claude email", "Sponsor email", "Paid by", "Team", "Purpose"] as const;
const PAYERS = { sponsor: "Sponsor", member: "Member" } as const;
const LONGEST = { Team: 100, Purpose: 500 } as const;

export type TeamsRow = {
  email: string;
  /** Empty when nobody has said yet. That row is skipped. */
  sponsor: string;
  payer: keyof typeof PAYERS;
  /** Only used for a team that does not exist yet. */
  team: string;
  purpose: string;
};

const isEmail = (text: string) => /^[^\s@]+@[^\s@]+$/.test(text);

/** Anything unexpected refuses the whole file, because a guess here would bill the wrong person. */
export function parseTeams(
  csv: string,
): { rows: TeamsRow[]; error?: never } | { error: string; rows?: never } {
  const text = copy.teamsFile;
  const { rows, error } = readCsv(csv, COLUMNS);
  if (error !== undefined) return { error };
  const found = new Map<string, TeamsRow>();
  for (const { line, read } of rows) {
    const email = read("Claude email").toLowerCase();
    const sponsor = read("Sponsor email").toLowerCase();
    const paidBy = read("Paid by").toLowerCase();
    if (!isEmail(email)) return { error: text.value(line, "Claude email", text.email) };
    if (sponsor && !isEmail(sponsor))
      return { error: text.value(line, "Sponsor email", text.email) };
    if (sponsor && paidBy !== "sponsor" && paidBy !== "member")
      return { error: text.value(line, "Paid by", text.payer) };
    for (const column of ["Team", "Purpose"] as const)
      if (read(column).length > LONGEST[column]) return { error: text.long(line, column) };
    if (found.has(email)) return { error: text.twice(line) };
    found.set(email, {
      email,
      sponsor,
      payer: paidBy === "sponsor" ? "sponsor" : "member",
      team: read("Team"),
      purpose: read("Purpose"),
    });
  }
  return { rows: [...found.values()] };
}

/** `Name` is only there to help whoever fills it in. */
export const writeTeams = (rows: (TeamsRow & { name: string })[]) =>
  writeCsv([
    ["Name", ...COLUMNS],
    ...rows.map((row) => [
      row.name,
      row.email,
      row.sponsor,
      row.sponsor && PAYERS[row.payer],
      row.team,
      row.purpose,
    ]),
  ]);
