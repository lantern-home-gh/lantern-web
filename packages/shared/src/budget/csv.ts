// csv.ts: a bank's CSV export read from its bytes into rows of fields: its text encoding, its delimiter, its quotes,
// and its line ends, as banks write them.

// The budget's statement imports (BUD-7) read files through it. It runs in the browser for the import's preview and on the server for the import, so both see the same rows.

/** The largest statement file read: 5 MB, years of a busy account. */
export const STATEMENT_MAX_BYTES = 5 * 1024 * 1024;

/** The most rows read from one file, counting a bank's header and account details and leaving out blank lines. */
export const STATEMENT_MAX_ROWS = 10_000;

/** The delimiters banks use: a comma, a semicolon where the comma is the decimal mark, or a tab. */
export type CsvDelimiter = "," | ";" | "\t";

/** The file's rows, or why there are none to show. */
export type CsvRead =
  | {
      readonly ok: true;
      /** Each row's fields as written, quotes taken off; blank rows are left out. */
      readonly rows: readonly (readonly string[])[];
      readonly delimiter: CsvDelimiter;
      readonly encoding: "utf-8" | "windows-1252";
    }
  | { readonly ok: false; readonly code: "too_large" | "too_many_rows" | "empty" };

const DELIMITERS: readonly CsvDelimiter[] = [",", ";", "\t"];

/** How many of the file's first lines choosing the delimiter looks at. */
const SAMPLE_LINES = 30;

/**
 * Windows-1252's code points for the bytes 0x80 to 0x9F, where it differs from Latin-1: "€" is 0x80. The five bytes it
 * leaves undefined decode to their C1 control characters, as the WHATWG Encoding standard has them.
 */
const WINDOWS_1252_HIGH: readonly number[] = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152,
  0x8d, 0x17d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122,
  0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
];

/**
 * Reads a statement file into rows.
 *
 * @param bytes - The file as uploaded.
 * @returns The rows with the delimiter and encoding found, or `too_large` (over {@link STATEMENT_MAX_BYTES}),
 *   `too_many_rows` (over {@link STATEMENT_MAX_ROWS}), or `empty` (no fields at all).
 */
export function readCsv(bytes: Uint8Array): CsvRead {
  if (bytes.byteLength > STATEMENT_MAX_BYTES) return { ok: false, code: "too_large" };
  const { text, encoding } = decodeStatement(bytes);
  let body = text;
  let delimiter: CsvDelimiter | undefined;
  // Excel's hint for the delimiter, which some banks write as the first line: "sep=;".
  const hint = /^sep=([,;\t])\r?\n/i.exec(body);
  if (hint !== null) {
    delimiter = hint[1] as CsvDelimiter;
    body = body.slice(hint[0].length);
  }
  delimiter ??= chooseDelimiter(body);
  const rows = parseRows(body, delimiter);
  if (rows === null) return { ok: false, code: "too_many_rows" };
  if (rows.length === 0) return { ok: false, code: "empty" };
  return { ok: true, rows, delimiter, encoding };
}

/**
 * The file's text: UTF-8 when its bytes are valid UTF-8 (a byte order mark taken off), else Windows-1252.
 *
 * NOTE: banks that don't write UTF-8 write their system's code page, which for the Latin alphabets Lantern's locales
 * use is Windows-1252, a superset of Latin-1 with "€" at 0x80. Bytes that aren't valid UTF-8 are almost never
 * accidental UTF-8, so failing to decode as UTF-8 is the test. Decoded by hand, since not every runtime's TextDecoder
 * knows windows-1252.
 *
 * @param bytes - The file.
 * @returns The text and the encoding it was read in.
 */
function decodeStatement(bytes: Uint8Array): { text: string; encoding: "utf-8" | "windows-1252" } {
  try {
    // A fatal decoder throws on invalid UTF-8; it drops a leading byte order mark itself.
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    const chars = Array.from(bytes, (byte) =>
      String.fromCharCode(
        byte >= 0x80 && byte <= 0x9f ? (WINDOWS_1252_HIGH[byte - 0x80] ?? byte) : byte,
      ),
    );
    const text = chars.join("");
    return { text, encoding: "windows-1252" };
  }
}

/**
 * The delimiter that splits the file's first lines most evenly: the one most lines agree on a field count of two or
 * more for, then the one giving more fields, then a comma before a semicolon before a tab.
 *
 * A file with a decimal comma split on commas also splits evenly, since every amount has its two decimals, but its
 * header and a bank's account lines above it don't, so the semicolon still wins.
 *
 * @param text - The file's text.
 * @returns The delimiter.
 */
function chooseDelimiter(text: string): CsvDelimiter {
  const sample = text.split(/\r\n|\n|\r/, SAMPLE_LINES * 2).join("\n");
  let best: { delimiter: CsvDelimiter; agreeing: number; fields: number } = {
    delimiter: ",",
    agreeing: 0,
    fields: 0,
  };
  for (const delimiter of DELIMITERS) {
    const counts = (parseRows(sample, delimiter) ?? [])
      .slice(0, SAMPLE_LINES)
      .map((row) => row.length);
    const tally = new Map<number, number>();
    for (const count of counts) if (count > 1) tally.set(count, (tally.get(count) ?? 0) + 1);
    for (const [fields, agreeing] of tally) {
      if (agreeing > best.agreeing || (agreeing === best.agreeing && fields > best.fields)) {
        best = { delimiter, agreeing, fields };
      }
    }
  }
  return best.delimiter;
}

/**
 * Splits the text into rows of fields, RFC 4180's way: a quoted field may hold the delimiter, line breaks, and a
 * doubled quote for a quote; a quote inside an unquoted field is kept as written. Lines may end in CRLF, LF, or CR.
 *
 * @param text - The file's text.
 * @param delimiter - The delimiter.
 * @returns The rows without blank ones, or null past {@link STATEMENT_MAX_ROWS}.
 */
function parseRows(text: string, delimiter: CsvDelimiter): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let wasQuoted = false;
  const endField = () => {
    // Spaces around an unquoted field are a bank's padding; a quoted field keeps what's inside its quotes.
    row.push(wasQuoted ? field : field.trim());
    field = "";
    wasQuoted = false;
  };
  const endRow = (): boolean => {
    endField();
    if (row.some((value) => value !== "")) rows.push(row);
    row = [];
    return rows.length <= STATEMENT_MAX_ROWS;
  };
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else quoted = false;
    } else if (char === '"' && field.trim() === "" && !wasQuoted) {
      quoted = true;
      wasQuoted = true;
      field = "";
    } else if (char === delimiter) endField();
    else if (wasQuoted && char === " ") {
      // A space between a closing quote and the delimiter is padding, not part of the field.
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      if (!endRow()) return null;
    } else field += char;
  }
  if (!endRow()) return null;
  return rows;
}
