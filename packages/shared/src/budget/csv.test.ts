// csv.test.ts: reading a bank's CSV export into rows: encodings, delimiters, quotes, line ends, and the limits.

// The three banks' fixture files are read in packages/core/src/budget/statements.test.ts, where tests may read files.

import { describe, expect, it } from "vitest";
import { readCsv, STATEMENT_MAX_BYTES, STATEMENT_MAX_ROWS } from "./csv";

// The UTF-8 bytes of some text.
function text(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

// The rows of a read that must have worked.
function rowsOf(bytes: Uint8Array) {
  const read = readCsv(bytes);
  if (!read.ok) throw new Error(`expected rows, got ${read.code}`);
  return read;
}

describe("BUD-7: readCsv", () => {
  it("drops a UTF-8 byte order mark from the first field", () => {
    const read = rowsOf(
      new Uint8Array([0xef, 0xbb, 0xbf, ...text("Date,Amount\n01/11/2026,1.00")]),
    );
    expect(read).toMatchObject({ delimiter: ",", encoding: "utf-8" });
    expect(read.rows[0]).toEqual(["Date", "Amount"]);
  });

  // 0x80 is "€" in Windows-1252, 0xFC "ü", and 0x96 an en dash; none of them is valid UTF-8 alone.
  it("reads bytes that aren't UTF-8 as Windows-1252", () => {
    const read = rowsOf(
      new Uint8Array([
        ...text("Betrag ("),
        0x80,
        ...text(");Gr"),
        0xfc,
        ...text("n "),
        0x96,
        ...text(" Laden\n"),
      ]),
    );
    expect(read.encoding).toBe("windows-1252");
    expect(read.rows[0]).toEqual(["Betrag (€)", "Grün – Laden"]);
  });

  it("keeps line breaks, delimiters, and doubled quotes inside quotes", () => {
    expect(rowsOf(text('a,"b\nc, ""d""",e\r\nf,g,h')).rows).toEqual([
      ["a", 'b\nc, "d"', "e"],
      ["f", "g", "h"],
    ]);
  });

  it("ends lines at CRLF, LF, or CR alone, as old Mac exports do", () => {
    expect(rowsOf(text("a,b\r\nc,d\ne,f\rg,h\r")).rows).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e", "f"],
      ["g", "h"],
    ]);
  });

  it("keeps an empty last column", () => {
    expect(rowsOf(text("a,b,\nc,d,")).rows[1]).toEqual(["c", "d", ""]);
  });

  it("trims unquoted fields, keeps a quoted field's spaces, and ignores spaces after a closing quote", () => {
    expect(rowsOf(text(' a , " b " ,c\n1,2,3')).rows[0]).toEqual(["a", " b ", "c"]);
  });

  // A decimal comma splits evenly on commas too; a header without one decides for the semicolon.
  it("chooses the semicolon for a decimal-comma file", () => {
    const read = rowsOf(text('"Datum";"Betrag"\n"01.11.2026";"-4,80"\n"02.11.2026";"-1.150,00"'));
    expect(read.delimiter).toBe(";");
    expect(read.rows[2]).toEqual(["02.11.2026", "-1.150,00"]);
  });

  it("chooses a tab when it splits the lines evenly", () => {
    expect(rowsOf(text("a\tb\tc\n1,5\t2\t3")).delimiter).toBe("\t");
  });

  it("follows Excel's sep= line and leaves it out", () => {
    const read = rowsOf(text("sep=;\na;b,c\nd;e,f"));
    expect(read.delimiter).toBe(";");
    expect(read.rows).toEqual([
      ["a", "b,c"],
      ["d", "e,f"],
    ]);
  });

  it("refuses a file over 5 MB", () => {
    expect(readCsv(new Uint8Array(STATEMENT_MAX_BYTES + 1))).toEqual({
      ok: false,
      code: "too_large",
    });
  });

  it("reads 10,000 rows and refuses one more", () => {
    expect(rowsOf(text("a,b\n".repeat(STATEMENT_MAX_ROWS))).rows).toHaveLength(STATEMENT_MAX_ROWS);
    expect(readCsv(text("a,b\n".repeat(STATEMENT_MAX_ROWS + 1)))).toEqual({
      ok: false,
      code: "too_many_rows",
    });
  });

  it("calls a file of blank lines empty", () => {
    expect(readCsv(text("\r\n , \n\n"))).toEqual({ ok: false, code: "empty" });
  });
});
