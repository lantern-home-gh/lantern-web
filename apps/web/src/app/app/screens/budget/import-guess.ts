// import-guess.ts: a first guess at a bank statement's column mapping, from its header's words and its first rows, so
// a new account's file needs a glance rather than eight choices.

// Only a guess: the import screen shows it in the mapping form to check, and the account keeps what was imported with
// (BUD-7). Column names are matched in English and German, the languages of the banks Lantern's fixtures are shaped
// like; any other file is mapped by hand once.

import {
  readStatementDate,
  STATEMENT_DATE_FORMATS,
  type StatementDateFormat,
  type StatementMapping,
} from "@app/shared";

/** How many of the file's first rows the header is looked for in: banks put their account's details above it. */
const HEADER_SEARCH = 10;

/** How many rows under the header the date format and the decimal mark are judged by. */
const SAMPLE_ROWS = 30;

/** Words a column's name holds, by what the column is, in the order they're tried. */
const WORDS = {
  date: ["posting date", "transaction date", "booking date", "buchungstag", "date", "datum"],
  debit: ["paid out", "money out", "debit", "withdrawal", "ausgang", "soll"],
  credit: ["paid in", "money in", "credit", "deposit", "eingang", "haben"],
  amount: ["amount", "betrag", "value", "umsatz"],
  payee: [
    "description",
    "payee",
    "merchant",
    "auftraggeber",
    "begünstigter",
    "empfänger",
    "name",
    "details",
  ],
  note: ["verwendungszweck", "reference", "memo", "notes"],
} as const;

/**
 * Guesses how to read a statement's rows.
 *
 * @param rows - The file's rows, from `readCsv`.
 * @param monthFirst - Whether the household's locale writes the month first (03/31), for dates that fit both ways.
 * @returns A mapping for the form to start from; a column it can't find is the first one.
 */
export function guessMapping(
  rows: readonly (readonly string[])[],
  monthFirst: boolean,
): StatementMapping {
  const headerRow = findHeader(rows);
  const names = (rows[headerRow] ?? []).map((cell) => cell.toLowerCase());
  const used = new Set<number>();
  // Each column answers one question, so the payee's "details" can't be the date's "posting date" again.
  const find = (words: readonly string[]): number | null => {
    for (const word of words) {
      const index = names.findIndex((name, column) => !used.has(column) && name.includes(word));
      if (index >= 0) {
        used.add(index);
        return index;
      }
    }
    return null;
  };
  const date = find(WORDS.date) ?? 0;
  const debit = find(WORDS.debit);
  const credit = find(WORDS.credit);
  const signed = debit === null || credit === null ? (find(WORDS.amount) ?? 0) : null;
  const payee = find(WORDS.payee) ?? 0;
  const note = find(WORDS.note);
  const sample = rows.slice(headerRow + 1, headerRow + 1 + SAMPLE_ROWS);
  const amountColumns = signed === null ? [debit ?? 0, credit ?? 0] : [signed];
  const decimal = guessDecimal(
    sample.flatMap((row) => amountColumns.map((column) => row[column] ?? "")),
  );
  return {
    headerRow,
    date,
    dateFormat: guessDateFormat(
      sample.map((row) => row[date] ?? ""),
      monthFirst,
    ),
    payee,
    note,
    amount:
      signed === null
        ? { kind: "columns", debit: debit ?? 0, credit: credit ?? 0 }
        : { kind: "signed", column: signed, spending: "negative" },
    decimal,
  };
}

/**
 * The header: the first of the file's first rows with three or more columns, one of them named like a date.
 *
 * @param rows - The file's rows.
 * @returns Its index, or 0 when none looks like one.
 */
function findHeader(rows: readonly (readonly string[])[]): number {
  const index = rows
    .slice(0, HEADER_SEARCH)
    .findIndex(
      (row) =>
        row.length >= 3 &&
        row.some((cell) => WORDS.date.some((word) => cell.toLowerCase().includes(word))),
    );
  return Math.max(index, 0);
}

/**
 * The decimal mark most of the amounts end in: "," for 4,80 and 1.234,56, else ".".
 *
 * @param cells - Amount cells from the first rows.
 * @returns The mark.
 */
function guessDecimal(cells: readonly string[]): "." | "," {
  const comma = cells.filter((cell) => /\d,\d{1,2}\s*\D*$/.test(cell.trim())).length;
  const dot = cells.filter((cell) => /\d\.\d{1,2}\s*\D*$/.test(cell.trim())).length;
  return comma > dot ? "," : ".";
}

/**
 * The date format that reads the most of the first rows' dates; between formats that read as many, such as day-first
 * and month-first for dates up to the 12th, the household's own order first.
 *
 * @param cells - Date cells from the first rows.
 * @param monthFirst - Whether the household's locale writes the month first.
 * @returns The format.
 */
function guessDateFormat(cells: readonly string[], monthFirst: boolean): StatementDateFormat {
  const order = monthFirst
    ? [...STATEMENT_DATE_FORMATS].sort(
        (a, b) => Number(b.startsWith("MM")) - Number(a.startsWith("MM")),
      )
    : STATEMENT_DATE_FORMATS;
  // Any format reads at least none, so the first replaces this.
  let best: { format: StatementDateFormat; read: number } = { format: "YYYY-MM-DD", read: -1 };
  for (const format of order) {
    const read = cells.filter((cell) => readStatementDate(cell, format) !== null).length;
    if (read > best.read) best = { format, read };
  }
  return best.format;
}
