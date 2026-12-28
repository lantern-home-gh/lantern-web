// statements.test.ts: the three banks' fixture exports read end to end, bytes to transactions, as the import reads
// them: a UK account's debit and credit columns, a US account's signed amounts, and an EU account's Windows-1252.

// The reader is @app/shared's; these tests live here because the shared package has no Node types to read files with.
// The fixtures and what they hold are described in fixtures/README.md.

import { readFileSync } from "node:fs";
import { readCsv, readStatement, type StatementMapping } from "@app/shared";
import { describe, expect, it } from "vitest";

// A fixture read into rows, with the delimiter and encoding found.
function read(name: string) {
  const result = readCsv(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
  if (!result.ok) throw new Error(`${name}: ${result.code}`);
  return result;
}

// The total of some lines' amounts.
function sum(lines: readonly { amount: bigint }[]): bigint {
  return lines.reduce((total, line) => total + line.amount, 0n);
}

const UK: StatementMapping = {
  headerRow: 0,
  date: 0,
  dateFormat: "DD/MM/YYYY",
  payee: 2,
  note: null,
  amount: { kind: "columns", debit: 3, credit: 4 },
  decimal: ".",
};

const US: StatementMapping = {
  headerRow: 0,
  date: 1,
  dateFormat: "MM/DD/YYYY",
  payee: 2,
  note: null,
  amount: { kind: "signed", column: 3, spending: "negative" },
  decimal: ".",
};

const EU: StatementMapping = {
  headerRow: 3,
  date: 0,
  dateFormat: "DD.MM.YYYY",
  payee: 3,
  note: 4,
  amount: { kind: "signed", column: 5, spending: "negative" },
  decimal: ",",
};

describe("BUD-7: the banks' fixture exports", () => {
  it("reads the UK export: a byte order mark, CRLF, and debit and credit columns", () => {
    const file = read("uk-bank.csv");
    expect(file).toMatchObject({ delimiter: ",", encoding: "utf-8" });
    // The byte order mark is gone from the first column's name.
    expect(file.rows[0]?.[0]).toBe("Date");
    const { lines, problems } = readStatement(file.rows, UK, "GBP");
    expect(problems).toEqual([]);
    expect(lines).toHaveLength(9);
    expect(lines[0]).toMatchObject({ row: 1, payee: "CITY COUNCIL TAX", amount: -14_200n });
    expect(lines[0]?.date.toString()).toBe("2026-10-31");
    expect(lines.map((line) => line.payee)).toEqual(
      expect.arrayContaining(["CAFÉ LUNA, HIGH ST", 'J SMITH "DINNER"']),
    );
    expect(lines.find((line) => line.payee === "MUSTER LTD SALARY")?.amount).toBe(215_000n);
    // The two identical rows on 10 October stay two transactions.
    expect(lines.filter((line) => line.date.toString() === "2026-10-10")).toHaveLength(2);
    // In 2,168.00, out 1,252.95.
    expect(sum(lines)).toBe(91_505n);
  });

  it("reads the US export: LF, quoted thousands, and signed amounts", () => {
    const file = read("us-bank.csv");
    expect(file.delimiter).toBe(",");
    const { lines, problems } = readStatement(file.rows, US, "USD");
    expect(problems).toEqual([]);
    expect(lines).toHaveLength(7);
    expect(lines.map((line) => line.payee)).toContain("SUNRISE DINER, AUSTIN TX");
    expect(lines.at(-1)).toMatchObject({ payee: "ACME WIDGETS PAYROLL", amount: 250_000n });
    expect(sum(lines)).toBe(224_267n);
  });

  it("reads the EU export: Windows-1252, semicolons, account lines above the header, and its closing balance", () => {
    const file = read("eu-bank.csv");
    expect(file).toMatchObject({ delimiter: ";", encoding: "windows-1252" });
    // Three account lines, the header, six transactions, and the closing balance; the blank line is left out.
    expect(file.rows).toHaveLength(11);
    expect(file.rows[3]).toContain("Betrag (€)");
    const { lines, problems } = readStatement(file.rows, EU, "EUR");
    expect(lines).toHaveLength(6);
    expect(lines[2]).toMatchObject({ payee: "Bäckerei Müller", note: "Brötchen", amount: -480n });
    expect(lines[3]?.amount).toBe(-115_000n);
    expect(lines[4]?.payee).toBe("Café Größe");
    expect(lines[5]).toMatchObject({ payee: "", note: "Kontoführung" });
    expect(sum(lines)).toBe(111_980n);
    // "Kontostand am 31.10.2026" isn't a date in the column's format.
    expect(problems).toEqual([{ row: 10, reason: "date" }]);
  });
});
