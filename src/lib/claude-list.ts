// The member list an admin exports from Claude: reading it, and comparing it with Monet.
// Nothing here has side effects.
import type { AccountStatus } from "~/lib/billing/bills";
import { copy } from "~/lib/copy";
import type { Seat } from "~/lib/seats";

const COLUMNS = ["Name", "Email", "Role", "Status", "Seat Tier"] as const;
const ROLES = ["Primary Owner", "Owner", "Membership Admin", "User"];
const STATUSES = { Active: "active", Pending: "pending" } as const;
const SEATS = { Standard: "standard", "Nonprofit Premium": "premium", Unassigned: null } as const;

export type ClaudeMember = {
  email: string;
  name: string;
  role: string;
  status: "active" | "pending";
  seat: Seat | null;
};

const has = <T extends object>(options: T, key: string): key is Extract<keyof T, string> =>
  Object.hasOwn(options, key);

/** Splits CSV text into rows, each with the line it starts on. Quotes may hold commas and lines. */
function readRows(text: string) {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((value) => value.trim() !== "")) rows.push({ line: start, cells });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === "\n") line++;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      cells.push(cell);
      cell = "";
    } else if (char === "\n") {
      endRow();
      start = line;
    } else if (char !== "\r") cell += char;
  }
  endRow();
  return { rows, cutOff: quoted };
}

/** Anything unexpected refuses the whole file, because a guess here would change who has a seat. */
export function parseMemberList(
  text: string,
): { members: ClaudeMember[]; error?: never } | { error: string; members?: never } {
  const errors = copy.memberList.errors;
  const { rows, cutOff } = readRows(text.replace(/^\uFEFF/, ""));
  const [header, ...body] = rows;
  const names = header?.cells.map((name) => name.trim()) ?? [];
  const missing = COLUMNS.filter((name) => !names.includes(name));
  if (missing.length > 0) return { error: errors.columns(missing.join(", ")) };
  if (cutOff) return { error: errors.cutOff };
  if (body.length === 0) return { error: errors.empty };

  const members = new Map<string, ClaudeMember>();
  for (const { line, cells } of body) {
    if (cells.length !== names.length) return { error: errors.row(line) };
    const read = (name: (typeof COLUMNS)[number]) => cells[names.indexOf(name)]!.trim();
    const email = read("Email").toLowerCase();
    const [role, status, tier] = [read("Role"), read("Status"), read("Seat Tier")];
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) return { error: errors.value(line, "Email") };
    if (!ROLES.includes(role)) return { error: errors.value(line, "Role") };
    if (!has(STATUSES, status)) return { error: errors.value(line, "Status") };
    if (!has(SEATS, tier)) return { error: errors.value(line, "Seat Tier") };
    if (members.has(email)) return { error: errors.twice(line) };
    members.set(email, {
      email,
      name: read("Name"),
      role,
      status: STATUSES[status],
      seat: SEATS[tier],
    });
  }
  return { members: [...members.values()] };
}

type TaskAction = "invite" | "change_seat" | "suspend" | "remove";
export const givesSeat = (action: TaskAction) => action === "invite" || action === "change_seat";

/** Whether Claude's list shows what an admin said they did. */
export function isDone(
  task: { action: TaskAction; toSeat: Seat | null },
  row: ClaudeMember | undefined,
) {
  if (givesSeat(task.action)) return row !== undefined && row.seat === task.toSeat;
  return task.action === "remove" ? row === undefined : (row?.seat ?? null) === null;
}

export type Mismatch = {
  /** `not_paid` is someone who already has a seat in Claude while Monet waits for the money. */
  kind: "missing" | "wrong_seat" | "still_there" | "not_paid";
  /** What Monet expects, and what Claude's list shows. */
  want: Seat | null;
  has: Seat | null;
};

/** Leave out anyone with a change that is waiting or not checked yet: they are meant to differ. */
export function findMismatch(
  account: { status: AccountStatus; seat: Seat | null },
  row: ClaudeMember | undefined,
): Mismatch | null {
  const claude = row?.seat ?? null;
  switch (account.status) {
    case "active":
    case "invited":
      if (!account.seat || claude === account.seat) return null;
      return { kind: row ? "wrong_seat" : "missing", want: account.seat, has: claude };
    case "suspended":
    case "removed":
      return claude && { kind: "still_there", want: null, has: claude };
    case "requested":
    case "awaiting_payment":
      return claude && { kind: "not_paid", want: null, has: claude };
    case "queued":
      return null;
  }
}
