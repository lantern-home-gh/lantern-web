// import-guess.test.ts: the first guess at a statement's columns, for files shaped like UK, US, and EU banks'.

import { describe, expect, it } from "vitest";
import { guessMapping } from "./import-guess";

describe("BUD-7: guessMapping", () => {
  it("finds a UK export's debit and credit columns and its day-first dates", () => {
    const rows = [
      ["Date", "Type", "Description", "Paid out", "Paid in", "Balance"],
      ["31/10/2026", "DD", "CITY COUNCIL TAX", "142.00", "", "1834.12"],
      ["28/10/2026", "BGC", "MUSTER LTD SALARY", "", "2,150.00", "1976.12"],
    ];
    expect(guessMapping(rows, true)).toEqual({
      headerRow: 0,
      date: 0,
      dateFormat: "DD/MM/YYYY",
      payee: 2,
      note: null,
      amount: { kind: "columns", debit: 3, credit: 4 },
      decimal: ".",
    });
  });

  it("finds a US export's signed amounts, taking Description over Details for the payee", () => {
    const rows = [
      ["Details", "Posting Date", "Description", "Amount", "Type", "Balance", "Check or Slip #"],
      ["DEBIT", "10/31/2026", "MONTHLY SERVICE FEE", "-12.00", "FEE_TRANSACTION", "2553.07", ""],
      ["CREDIT", "10/01/2026", "ACME WIDGETS PAYROLL", "2,500.00", "ACH_CREDIT", "2810.40", ""],
    ];
    expect(guessMapping(rows, false)).toMatchObject({
      date: 1,
      dateFormat: "MM/DD/YYYY",
      payee: 2,
      amount: { kind: "signed", column: 3, spending: "negative" },
      decimal: ".",
    });
  });

  it("finds an EU export's header under the account's details, its note, and its decimal comma", () => {
    const rows = [
      ["Kontoinhaber:", "Erika Mustermann"],
      ["IBAN:", "DE00 0000 0000 0000 0000 00"],
      ["Zeitraum:", "01.10.2026 - 31.10.2026"],
      [
        "Buchungstag",
        "Valuta",
        "Buchungstext",
        "Auftraggeber / Begünstigter",
        "Verwendungszweck",
        "Betrag (€)",
      ],
      ["01.10.2026", "01.10.2026", "Gutschrift", "Muster GmbH", "Gehalt Oktober", "2.350,00"],
      ["02.10.2026", "02.10.2026", "Lastschrift", "Stadtwerke", "Strom Oktober", "-64,00"],
    ];
    expect(guessMapping(rows, false)).toEqual({
      headerRow: 3,
      date: 0,
      dateFormat: "DD.MM.YYYY",
      payee: 3,
      note: 4,
      amount: { kind: "signed", column: 5, spending: "negative" },
      decimal: ",",
    });
  });

  it("follows the household's order for dates that read both ways", () => {
    const rows = [
      ["Date", "Payee", "Amount"],
      ["03/04/2026", "Shop", "-1.00"],
    ];
    expect(guessMapping(rows, true).dateFormat).toBe("MM/DD/YYYY");
    expect(guessMapping(rows, false).dateFormat).toBe("DD/MM/YYYY");
  });

  it("starts from the first row and column when nothing is named", () => {
    expect(guessMapping([["2026-11-05", "Shop", "-1.00"]], false)).toMatchObject({
      headerRow: 0,
      date: 0,
      dateFormat: "YYYY-MM-DD",
    });
  });
});
