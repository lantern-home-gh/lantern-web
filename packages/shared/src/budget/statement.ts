// statement.ts: a bank statement's rows read into dated, signed transactions in minor units, by the column mapping
// saved for its account: which columns hold the date, payee, and amount, and how the bank writes them.

// The budget's statement imports (BUD-7) read files through it. Dates and number formats are chosen in the mapping rather than guessed per file: 03/04/2026 is March in one bank's
// export and April in another's, and only the person importing knows which. The preview and the server read the
// same way, so what the preview shows is what's imported.

import * as z from "zod";
import { Temporal } from "../temporal";
import { MAX_MINOR } from "./arithmetic";
import { minorDigits } from "./money";

/** How a bank writes its dates, day and month numbers with or without a leading zero; a time after one is ignored. */
export const STATEMENT_DATE_FORMATS = [
  "YYYY-MM-DD",
  "DD/MM/YYYY",
  "MM/DD/YYYY",
  "DD.MM.YYYY",
  "DD-MM-YYYY",
  "YYYY/MM/DD",
  "DD/MM/YY",
  "MM/DD/YY",
] as const;

/** One of {@link STATEMENT_DATE_FORMATS}. */
export type StatementDateFormat = (typeof STATEMENT_DATE_FORMATS)[number];

const column = z.int().min(0).max(200);

/**
 * An account's column mapping, chosen once in the import's preview and saved with the account. Columns count from 0.
 * `amount` is one signed column, or a debit (money out) and a credit (money in) column as many UK banks write them.
 */
export const statementMappingSchema = z.object({
  /** The row holding the column names: it and the rows above it (a bank's account details) aren't transactions. */
  headerRow: z.int().min(0).max(100),
  date: column,
  dateFormat: z.enum(STATEMENT_DATE_FORMATS),
  payee: column,
  /** A second column kept as the transaction's note, such as a German bank's Verwendungszweck. */
  note: column.nullable(),
  amount: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("signed"),
      column,
      /** Whether money out is written negative, as on a current account, or positive, as on many credit cards. */
      spending: z.enum(["negative", "positive"]),
    }),
    z.object({ kind: z.literal("columns"), debit: column, credit: column }),
  ]),
  /** The decimal mark: "." for 1,234.56, "," for 1.234,56. */
  decimal: z.enum([".", ","]),
});

/** An account's column mapping. */
export type StatementMapping = z.infer<typeof statementMappingSchema>;

/** One transaction read from a statement. */
export interface StatementLine {
  /** Its row among the file's rows, as {@link readCsv} gives them. */
  readonly row: number;
  readonly date: Temporal.PlainDate;
  readonly payee: string;
  readonly note: string | null;
  /** Minor units: money in positive, money out negative. */
  readonly amount: bigint;
}

/** A row under the header that isn't a transaction, with why: a footer, a balance line, or a cell that won't read. */
export interface StatementProblem {
  readonly row: number;
  readonly reason: "date" | "amount" | "columns";
}

/**
 * Reads a statement's rows by its account's mapping.
 *
 * @param rows - The file's rows, from `readCsv`.
 * @param mapping - The account's mapping.
 * @param currency - The household's currency, for its minor digits.
 * @returns The transactions in the file's order, and the rows under the header that didn't read as one.
 */
export function readStatement(
  rows: readonly (readonly string[])[],
  mapping: StatementMapping,
  currency: string,
): { lines: StatementLine[]; problems: StatementProblem[] } {
  const digits = minorDigits(currency);
  const lines: StatementLine[] = [];
  const problems: StatementProblem[] = [];
  const columns =
    mapping.amount.kind === "signed"
      ? [mapping.date, mapping.payee, mapping.amount.column]
      : [mapping.date, mapping.payee, mapping.amount.debit, mapping.amount.credit];
  const widest = Math.max(...columns, mapping.note ?? 0);
  rows.forEach((cells, row) => {
    if (row <= mapping.headerRow) return;
    if (cells.length <= widest) {
      problems.push({ row, reason: "columns" });
      return;
    }
    const date = readStatementDate(cellAt(cells, mapping.date), mapping.dateFormat);
    if (date === null) {
      problems.push({ row, reason: "date" });
      return;
    }
    const amount = amountOf(cells, mapping, digits);
    if (amount === null) {
      problems.push({ row, reason: "amount" });
      return;
    }
    const note = mapping.note === null ? "" : cellAt(cells, mapping.note);
    lines.push({
      row,
      date,
      payee: cellAt(cells, mapping.payee),
      note: note === "" ? null : note,
      amount,
    });
  });
  return { lines, problems };
}

/**
 * A row's amount, signed money in positive.
 *
 * @param cells - The row.
 * @param mapping - The account's mapping.
 * @param digits - The currency's minor digits.
 * @returns Minor units, or null when the amount won't read or a debit and credit row has neither.
 */
function amountOf(
  cells: readonly string[],
  mapping: StatementMapping,
  digits: number,
): bigint | null {
  const { amount } = mapping;
  if (amount.kind === "signed") {
    const value = readStatementAmount(cellAt(cells, amount.column), mapping.decimal, digits);
    if (value === null) return null;
    return amount.spending === "negative" ? value : -value;
  }
  const debitText = cellAt(cells, amount.debit);
  const creditText = cellAt(cells, amount.credit);
  if (debitText === "" && creditText === "") return null;
  const debit = debitText === "" ? 0n : readStatementAmount(debitText, mapping.decimal, digits);
  const credit = creditText === "" ? 0n : readStatementAmount(creditText, mapping.decimal, digits);
  if (debit === null || credit === null) return null;
  // Some banks sign the debit column too; money out is money out either way.
  return abs(credit) - abs(debit);
}

/**
 * A row's cell, trimmed.
 *
 * @param cells - The row.
 * @param index - The column.
 * @returns The cell's text, or "" past the row's end.
 */
function cellAt(cells: readonly string[], index: number): string {
  return cells[index]?.trim() ?? "";
}

/**
 * A minor-units amount without its sign.
 *
 * @param value - The amount.
 * @returns Its magnitude.
 */
function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/**
 * Reads an amount as a bank writes it: "1,234.56" or "1.234,56" by the decimal mark, with a currency symbol or code,
 * spaces or apostrophes between thousands, and a minus in front or behind, a Unicode minus, a plus, or parentheses
 * for a negative.
 *
 * @param text - The cell.
 * @param decimal - The decimal mark.
 * @param digits - The currency's minor digits; more decimals than that round half away from zero.
 * @returns Minor units, or null for an empty cell, anything else that isn't a number, or one past `MAX_MINOR`.
 */
export function readStatementAmount(
  text: string,
  decimal: "." | ",",
  digits: number,
): bigint | null {
  // Spaces and apostrophes between thousands, and a currency symbol or code on either side of the sign, go first.
  let value = text.replace(/[^\d+\-−.,()]/g, "");
  let negative = false;
  if (/^\(.*\)$/.test(value)) {
    negative = true;
    value = value.slice(1, -1);
  }
  // One sign, in front or behind; a second is left for the pattern below to refuse.
  if (/^[-−]/.test(value)) {
    negative = !negative;
    value = value.slice(1);
  } else if (/[-−]$/.test(value)) {
    negative = !negative;
    value = value.slice(0, -1);
  } else if (value.startsWith("+")) value = value.slice(1);
  value = decimal === "." ? value.replaceAll(",", "") : value.replaceAll(".", "").replace(",", ".");
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (match === null) return null;
  const whole = match[1] ?? "0";
  const fraction = match[2] ?? "";
  let minor = BigInt(whole + fraction.slice(0, digits).padEnd(digits, "0"));
  // Rounded half away from zero, as money is rounded; banks rarely write more decimals than the currency has.
  if (fraction.length > digits && Number(fraction[digits]) >= 5) minor += 1n;
  if (minor > MAX_MINOR) return null;
  return negative ? -minor : minor;
}

/** What finding a line again in a later file compares: its day, amount, payee, and note. */
export interface StatementLineIdentity {
  readonly date: Temporal.PlainDate;
  readonly amount: bigint | number;
  readonly payee: string | null;
  readonly note: string | null;
}

/**
 * A line's identity across files: its day, amount, payee, and note, the text compared without case or runs of spaces,
 * since a bank exports the same transaction the same way each time.
 *
 * @param line - The line.
 * @returns The identity, as text.
 */
export function statementLineKey(line: StatementLineIdentity): string {
  const text = (value: string | null) => (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return [line.date.toString(), String(line.amount), text(line.payee), text(line.note)].join(
    "\u001f",
  );
}

/**
 * Each line's place among the identical lines before it in its file: 0 for the first, 1 for a second the same, and so
 * on. Two identical coffees on one day stay two transactions, and importing the file again finds both.
 *
 * NOTE: the place counts every line in the file, chosen or not, so the import screen works it out from the whole file
 * and sends it with each line chosen: a line left unticked this time keeps the next one's place unchanged.
 *
 * @param lines - The file's lines, in its order.
 * @returns Each line's place, in the same order.
 */
export function lineOccurrences(lines: readonly StatementLineIdentity[]): number[] {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const key = statementLineKey(line);
    const place = seen.get(key) ?? 0;
    seen.set(key, place + 1);
    return place;
  });
}

/** Each format's pattern, its numbers in the order they're written, and which of day, month, and year each is. */
const DATE_PATTERNS: Record<
  StatementDateFormat,
  { pattern: RegExp; order: readonly ("d" | "m" | "y")[] }
> = {
  "YYYY-MM-DD": { pattern: /^(\d{4})-(\d{1,2})-(\d{1,2})/, order: ["y", "m", "d"] },
  "DD/MM/YYYY": { pattern: /^(\d{1,2})\/(\d{1,2})\/(\d{4})/, order: ["d", "m", "y"] },
  "MM/DD/YYYY": { pattern: /^(\d{1,2})\/(\d{1,2})\/(\d{4})/, order: ["m", "d", "y"] },
  "DD.MM.YYYY": { pattern: /^(\d{1,2})\.(\d{1,2})\.(\d{4})/, order: ["d", "m", "y"] },
  "DD-MM-YYYY": { pattern: /^(\d{1,2})-(\d{1,2})-(\d{4})/, order: ["d", "m", "y"] },
  "YYYY/MM/DD": { pattern: /^(\d{4})\/(\d{1,2})\/(\d{1,2})/, order: ["y", "m", "d"] },
  "DD/MM/YY": { pattern: /^(\d{1,2})\/(\d{1,2})\/(\d{2})/, order: ["d", "m", "y"] },
  "MM/DD/YY": { pattern: /^(\d{1,2})\/(\d{1,2})\/(\d{2})/, order: ["m", "d", "y"] },
};

/**
 * Reads a date in the account's format. What follows it, after a space or a "T", is a time, which is ignored.
 *
 * @param text - The cell.
 * @param format - The account's date format.
 * @returns The date, or null when it doesn't match the format or isn't a real day (31/02/2026).
 */
export function readStatementDate(
  text: string,
  format: StatementDateFormat,
): Temporal.PlainDate | null {
  const { pattern, order } = DATE_PATTERNS[format];
  const value = text.trim();
  const match = pattern.exec(value);
  if (match === null) return null;
  const rest = value.slice(match[0].length);
  if (rest !== "" && !/^[ T]/.test(rest)) return null;
  const parts = { d: 0, m: 0, y: 0 };
  order.forEach((part, index) => {
    parts[part] = Number(match[index + 1]);
  });
  // A two-digit year is this century's: statements are of recent spending.
  const year = parts.y < 100 ? 2000 + parts.y : parts.y;
  try {
    return Temporal.PlainDate.from({ year, month: parts.m, day: parts.d }, { overflow: "reject" });
  } catch {
    return null;
  }
}
