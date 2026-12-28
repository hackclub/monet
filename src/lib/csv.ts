// Reading and writing CSV files. Nothing here has side effects.
import { copy } from "~/lib/copy";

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

export type CsvRow<Column extends string> = {
  line: number;
  read: (column: Column) => string;
};

/** The rows of a file that has at least these columns, in any order, or why it cannot be read. */
export function readCsv<Column extends string>(
  text: string,
  needed: readonly Column[],
): { rows: CsvRow<Column>[]; error?: never } | { error: string; rows?: never } {
  const errors = copy.csv;
  const { rows, cutOff } = readRows(text.replace(/^\uFEFF/, ""));
  const [header, ...body] = rows;
  const names = header?.cells.map((name) => name.trim()) ?? [];
  const missing = needed.filter((name) => !names.includes(name));
  if (missing.length > 0) return { error: errors.columns(missing.join(", ")) };
  if (cutOff) return { error: errors.cutOff };
  if (body.length === 0) return { error: errors.empty };
  const odd = body.find(({ cells }) => cells.length !== names.length);
  if (odd) return { error: errors.row(odd.line) };
  return {
    rows: body.map(({ line, cells }) => ({
      line,
      read: (column) => cells[names.indexOf(column)]!.trim(),
    })),
  };
}

/** A space in front stops a spreadsheet from running text that looks like a formula. */
const cell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? ` ${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
export const writeCsv = (rows: readonly (readonly string[])[]) =>
  `${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
