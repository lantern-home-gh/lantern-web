// statement.test.ts: a statement's rows read into transactions by an account's mapping: amounts as banks write them,
// dates in each format, and the rows that aren't transactions.

// The three banks' fixture files are read in packages/core/src/budget/statements.test.ts, where tests may read files.

import { describe, expect, it } from "vitest";
import { Temporal } from "../temporal";
import {
  lineOccurrences,
  readStatement,
  readStatementAmount,
  readStatementDate,
  statementLineKey,
  statementMappingSchema,
  type StatementMapping,
} from "./statement";

const DEBIT_CREDIT: StatementMapping = {
  headerRow: 0,
  date: 0,
  dateFormat: "DD/MM/YYYY",
  payee: 1,
  note: null,
  amount: { kind: "columns", debit: 2, credit: 3 },
  decimal: ".",
};

const SIGNED: StatementMapping = {
  headerRow: 1,
  date: 0,
  dateFormat: "DD.MM.YYYY",
  payee: 1,
  note: 2,
  amount: { kind: "signed", column: 3, spending: "negative" },
  decimal: ",",
};

describe("BUD-7: readStatement", () => {
  it("reads debit and credit columns, money out negative", () => {
    const { lines, problems } = readStatement(
      [
        ["Date", "Description", "Paid out", "Paid in"],
        ["31/10/2026", "CITY COUNCIL TAX", "142.00", ""],
        ["28/10/2026", " MUSTER LTD ", "", "2,150.00"],
      ],
      DEBIT_CREDIT,
      "GBP",
    );
    expect(problems).toEqual([]);
    expect(lines.map((line) => [line.row, line.date.toString(), line.payee, line.amount])).toEqual([
      [1, "2026-10-31", "CITY COUNCIL TAX", -14_200n],
      [2, "2026-10-28", "MUSTER LTD", 215_000n],
    ]);
  });

  it("skips the rows down to the header, and keeps a note", () => {
    const { lines } = readStatement(
      [
        ["IBAN:", "DE00"],
        ["Datum", "Name", "Zweck", "Betrag"],
        ["05.10.2026", "Bäckerei Müller", "Brötchen", "-4,80"],
        ["06.10.2026", "Muster GmbH", "", "2.350,00"],
      ],
      SIGNED,
      "EUR",
    );
    expect(lines).toMatchObject([
      { row: 2, payee: "Bäckerei Müller", note: "Brötchen", amount: -480n },
      { row: 3, note: null, amount: 235_000n },
    ]);
  });

  it("turns a credit card's positive spending into money out", () => {
    const card: StatementMapping = {
      ...SIGNED,
      amount: { kind: "signed", column: 3, spending: "positive" },
    };
    const { lines } = readStatement([[], ["h"], ["02.11.2026", "Shop", "", "19,99"]], card, "EUR");
    expect(lines[0]?.amount).toBe(-1_999n);
  });

  it("counts a signed debit as money out, and refuses a row with neither debit nor credit", () => {
    const { lines, problems } = readStatement(
      [["h"], ["01/11/2026", "Shop", "-5.00", ""], ["02/11/2026", "Note", "", ""]],
      DEBIT_CREDIT,
      "GBP",
    );
    expect(lines.map((line) => line.amount)).toEqual([-500n]);
    expect(problems).toEqual([{ row: 2, reason: "amount" }]);
  });

  it("reports a closing balance under the transactions, and a row too short for the mapping", () => {
    const { problems } = readStatement(
      [["h"], ["Closing balance", "", "", "1,120.30"], ["01/11/2026", "x"]],
      DEBIT_CREDIT,
      "GBP",
    );
    expect(problems).toEqual([
      { row: 1, reason: "date" },
      { row: 2, reason: "columns" },
    ]);
  });

  it("checks a mapping on the wire", () => {
    expect(statementMappingSchema.safeParse(SIGNED).success).toBe(true);
    expect(statementMappingSchema.safeParse({ ...SIGNED, dateFormat: "D/M" }).success).toBe(false);
    expect(statementMappingSchema.safeParse({ ...SIGNED, decimal: " " }).success).toBe(false);
  });
});

describe("BUD-7: readStatementAmount", () => {
  it.each([
    ["1,234.56", ".", 123_456n],
    ["1.234,56", ",", 123_456n],
    ["-64,00", ",", -6_400n],
    ["(12.50)", ".", -1_250n],
    ["12.50-", ".", -1_250n],
    ["−3,20", ",", -320n],
    ["+18.00", ".", 1_800n],
    ["£1,250.00", ".", 125_000n],
    ["-£4.20", ".", -420n],
    ["(£4.20)", ".", -420n],
    ["1.902,15 €", ",", 190_215n],
    ["EUR 7,90", ",", 790n],
    ["1'234.50", ".", 123_450n],
    ["1 234,50", ",", 123_450n],
    ["12.345", ".", 1_235n],
    ["-12.345", ".", -1_235n],
    ["7", ".", 700n],
  ] as const)("reads %s with %s as the decimal mark", (value, decimal, minor) => {
    expect(readStatementAmount(value, decimal, 2)).toBe(minor);
  });

  it("reads the yen's whole units", () => {
    expect(readStatementAmount("¥1,235", ".", 0)).toBe(1_235n);
  });

  it.each(["", "abc", "1.2.3", "--5", "-5-", "1,2,3.4.5"])("refuses %j", (value) => {
    expect(readStatementAmount(value, ".", 2)).toBeNull();
  });

  it("refuses an amount past MAX_MINOR", () => {
    expect(readStatementAmount("9".repeat(20), ".", 2)).toBeNull();
  });
});

describe("BUD-7: readStatementDate", () => {
  it.each([
    ["2026-11-05", "YYYY-MM-DD"],
    ["05/11/2026", "DD/MM/YYYY"],
    ["11/05/2026", "MM/DD/YYYY"],
    ["5.11.2026", "DD.MM.YYYY"],
    ["05-11-2026", "DD-MM-YYYY"],
    ["2026/11/05", "YYYY/MM/DD"],
    ["05/11/26", "DD/MM/YY"],
    ["11/5/26", "MM/DD/YY"],
    ["2026-11-05 14:32:00", "YYYY-MM-DD"],
    ["2026-11-05T14:32", "YYYY-MM-DD"],
  ] as const)("reads %s as %s", (value, format) => {
    expect(readStatementDate(value, format)?.toString()).toBe("2026-11-05");
  });

  it("refuses a day that doesn't exist, the wrong format, and text after the date", () => {
    expect(readStatementDate("31/02/2026", "DD/MM/YYYY")).toBeNull();
    expect(readStatementDate("2026-11-05", "DD/MM/YYYY")).toBeNull();
    expect(readStatementDate("05/11/2026x", "DD/MM/YYYY")).toBeNull();
    // A four-digit year doesn't pass as a two-digit one.
    expect(readStatementDate("05/11/2026", "DD/MM/YY")).toBeNull();
  });
});

describe("BUD-7: statementLineKey and lineOccurrences", () => {
  const coffee = {
    date: Temporal.PlainDate.from("2026-10-10"),
    amount: -320n,
    payee: "CORNER CAFE",
    note: null,
  };

  it("matches a line exported again with other case and spacing, amount as a number or a bigint", () => {
    expect(statementLineKey({ ...coffee, payee: "  corner   cafe ", amount: -320 })).toBe(
      statementLineKey(coffee),
    );
    expect(statementLineKey({ ...coffee, note: "Flat white" })).not.toBe(statementLineKey(coffee));
  });

  it("numbers identical lines in the file's order, each kind from 0", () => {
    const refund = { ...coffee, amount: 320n };
    expect(lineOccurrences([coffee, refund, coffee, coffee, refund])).toEqual([0, 0, 1, 2, 1]);
  });
});
