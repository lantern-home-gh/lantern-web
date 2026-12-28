// import-choices.test.ts: the import preview's rules: which lines start ticked, what Import sends, and what it waits for.

import { Temporal, type StatementLine } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  categoryOf,
  filingOf,
  importBody,
  isTicked,
  linePartsOf,
  merchantSplit,
  startsTicked,
  unfiled,
  type LineCheck,
  type PreviewChoices,
} from "./import-choices";

// A line on 2 March from the file's row given.
function line(row: number, amount: bigint, payee = "CORNER CAFE"): StatementLine {
  return { row, date: Temporal.PlainDate.from("2031-03-02"), payee, note: null, amount };
}

const ME = "0190f3a0-0000-7000-8000-0000000000e1";
const SAM = "0190f3a0-0000-7000-8000-0000000000e2";
const RENT = "0190f3a0-0000-7000-8000-0000000000c1";

const LANDLORD = "0190f3a0-0000-7000-8000-0000000000f1";

// A check whose line's merchant files it under rent, the importer splitting it equally with Sam (BUD-9).
const BY_MERCHANT: LineCheck = {
  imported: false,
  similar: null,
  merchant: {
    id: LANDLORD,
    name: "Landlord",
    categoryId: RENT,
    split: { mode: "equal", others: [{ memberId: SAM }] },
  },
};

const NONE: PreviewChoices = { ticked: new Map(), categories: new Map() };
const SIMILAR = {
  id: "0190f3a0-0000-7000-8000-000000000001",
  date: Temporal.PlainDate.from("2031-03-01"),
  amount: 320,
  payee: "Cafe",
};

describe("BUD-7: the import preview", () => {
  it("ticks money out, leaving money in, lines imported before, and look-alikes unticked", () => {
    expect(startsTicked(line(1, -320n), undefined)).toBe(true);
    expect(startsTicked(line(1, 250_000n), undefined)).toBe(false);
    expect(startsTicked(line(1, -320n), { imported: true, similar: null, merchant: null })).toBe(
      false,
    );
    expect(
      startsTicked(line(1, -320n), { imported: false, similar: SIMILAR, merchant: null }),
    ).toBe(false);
  });

  it("follows the person's ticks, but never ticks a line imported before", () => {
    const choices: PreviewChoices = {
      ticked: new Map([
        [1, true],
        [2, false],
      ]),
      categories: new Map(),
    };
    expect(isTicked(line(1, 250_000n), undefined, choices)).toBe(true);
    expect(isTicked(line(2, -320n), undefined, choices)).toBe(false);
    expect(
      isTicked(line(1, 250_000n), { imported: true, similar: null, merchant: null }, choices),
    ).toBe(false);
  });

  it("waits for a category on every ticked line", () => {
    const lines = [line(1, -320n), line(2, -480n), line(3, 250_000n)];
    expect(unfiled(lines, [], NONE)).toEqual([1, 2]);
    expect(unfiled(lines, [], { ...NONE, categories: new Map([[1, "groceries"]]) })).toEqual([2]);
  });

  it("sends the ticked lines with their categories and places, in the statement's sign", () => {
    const lines = [line(1, -320n), line(2, -320n), line(3, 250_000n, "")];
    const choices: PreviewChoices = {
      ticked: new Map([[3, true]]),
      categories: new Map([
        [1, "groceries"],
        [3, "salary"],
      ]),
    };
    const body = importBody({
      account: { name: "Current account" },
      mapping: {
        headerRow: 0,
        date: 0,
        dateFormat: "DD/MM/YYYY",
        payee: 1,
        note: null,
        amount: { kind: "signed", column: 2, spending: "negative" },
        decimal: ".",
      },
      fileName: "march.csv",
      lines,
      occurrences: [0, 1, 0],
      checks: [],
      choices,
      kinds: new Map(),
      payerId: ME,
    });
    // The second coffee has no category yet, so it waits; its place stays 1 for when it's chosen.
    expect(body.lines).toEqual([
      {
        date: "2031-03-02",
        amount: -320,
        payee: "CORNER CAFE",
        note: null,
        occurrence: 0,
        categoryId: "groceries",
        merchantId: null,
      },
      {
        date: "2031-03-02",
        amount: 250_000,
        payee: null,
        note: null,
        occurrence: 0,
        categoryId: "salary",
        merchantId: null,
      },
    ]);
  });

  it("files a line under its merchant's category until the person chooses another (#1606, BUD-9)", () => {
    expect(categoryOf(line(1, -95_001n), BY_MERCHANT, NONE)).toBe(RENT);
    expect(unfiled([line(1, -95_001n)], [BY_MERCHANT], NONE)).toEqual([]);
    const chosen = { ...NONE, categories: new Map([[1, "groceries"]]) };
    expect(categoryOf(line(1, -95_001n), BY_MERCHANT, chosen)).toBe("groceries");
  });

  it("works the importer's split for the merchant out for the line's total in the transaction's direction, the importer taking the odd penny", () => {
    expect(merchantSplit(line(1, -95_001n), BY_MERCHANT, "expense", ME)).toEqual([
      { memberId: ME, amount: 47_501 },
      { memberId: SAM, amount: 47_500 },
    ]);
    // Income is never split.
    expect(merchantSplit(line(1, 95_001n), BY_MERCHANT, "income", ME)).toBeUndefined();
  });

  it("sends the merchant with the line, and its split only while its category stands", () => {
    const base = {
      account: { name: "Current account" },
      mapping: {
        headerRow: 0,
        date: 0,
        dateFormat: "DD/MM/YYYY",
        payee: 1,
        note: null,
        amount: { kind: "signed", column: 2, spending: "negative" },
        decimal: ".",
      },
      fileName: "rent.csv",
      lines: [line(1, -95_000n, "LANDLORD")],
      occurrences: [0],
      checks: [BY_MERCHANT],
      kinds: new Map([
        [RENT, "expense" as const],
        ["groceries", "expense" as const],
      ]),
      payerId: ME,
    } as const;
    expect(importBody({ ...base, choices: NONE }).lines[0]).toMatchObject({
      categoryId: RENT,
      merchantId: LANDLORD,
      split: [
        { memberId: ME, amount: 47_500 },
        { memberId: SAM, amount: 47_500 },
      ],
    });
    const refiled = importBody({
      ...base,
      choices: { ...NONE, categories: new Map([[1, "groceries"]]) },
    });
    expect(refiled.lines[0]?.split).toBeUndefined();
    expect(refiled.lines[0]?.merchantId).toBe(LANDLORD);
  });

  // #1829: a resemblance is only a suggestion until the person confirms it.
  it("BUD-9: files a suggested merchant only once confirmed, and then learns its payee", () => {
    const suggested: LineCheck = {
      ...BY_MERCHANT,
      merchant: {
        ...(BY_MERCHANT.merchant ?? { id: LANDLORD, name: "", categoryId: RENT, split: null }),
        how: "suggested",
      },
    };
    const lines = [line(1, -95_000n, "LANDLORD LTD")];
    expect(categoryOf(lines[0] ?? line(1, 0n), suggested, NONE)).toBeUndefined();
    const confirmed = { ...NONE, confirmed: new Set([1]) };
    expect(categoryOf(lines[0] ?? line(1, 0n), suggested, confirmed)).toBe(RENT);
    const base = {
      account: { name: "Current account" },
      mapping: {
        headerRow: 0,
        date: 0,
        dateFormat: "DD/MM/YYYY",
        payee: 1,
        note: null,
        amount: { kind: "signed", column: 2, spending: "negative" },
        decimal: ".",
      },
      fileName: "rent.csv",
      lines,
      occurrences: [0],
      checks: [suggested],
      kinds: new Map([[RENT, "expense" as const]]),
      payerId: ME,
    } as const;
    expect(importBody({ ...base, choices: confirmed }).lines[0]).toMatchObject({
      merchantId: LANDLORD,
      learnAlias: true,
    });
    // An alias's merchant files without asking, and has nothing to learn.
    expect(
      importBody({ ...base, checks: [BY_MERCHANT], choices: NONE }).lines[0],
    ).not.toHaveProperty("learnAlias");
  });

  // #1831: SPEC BUD-9's Costco at 80% Groceries and 20% Household, filed as one bill of two parts.
  it("BUD-9: files a line by its merchant's proportions, each part split by the importer's own split", () => {
    const GROCERIES = "0190f3a0-0000-7000-8000-0000000000c2";
    const HOUSEHOLD = "0190f3a0-0000-7000-8000-0000000000c3";
    const COSTCO = "0190f3a0-0000-7000-8000-0000000000f2";
    const check: LineCheck = {
      imported: false,
      similar: null,
      merchant: {
        id: COSTCO,
        name: "Costco",
        how: "alias",
        categoryId: GROCERIES,
        parts: [
          { categoryId: GROCERIES, share: 8000 },
          { categoryId: HOUSEHOLD, share: 2000 },
        ],
        split: { mode: "equal", others: [{ memberId: SAM }] },
      },
    };
    const costco = line(1, -20_001n, "COSTCO WHSE 0456");
    expect(linePartsOf(costco, check, NONE)).toEqual([
      { categoryId: GROCERIES, amount: -16_001 },
      { categoryId: HOUSEHOLD, amount: -4000 },
    ]);
    const body = importBody({
      account: { name: "Current account" },
      mapping: {
        headerRow: 0,
        date: 0,
        dateFormat: "DD/MM/YYYY",
        payee: 1,
        note: null,
        amount: { kind: "signed", column: 2, spending: "negative" },
        decimal: ".",
      },
      fileName: "costco.csv",
      lines: [costco],
      occurrences: [0],
      checks: [check],
      choices: NONE,
      kinds: new Map([
        [GROCERIES, "expense" as const],
        [HOUSEHOLD, "expense" as const],
      ]),
      payerId: ME,
    });
    expect(body.lines[0]).toMatchObject({
      categoryId: GROCERIES,
      merchantId: COSTCO,
      parts: [
        {
          categoryId: GROCERIES,
          amount: -16_001,
          split: [
            { memberId: ME, amount: 8001 },
            { memberId: SAM, amount: 8000 },
          ],
        },
        {
          categoryId: HOUSEHOLD,
          amount: -4000,
          split: [
            { memberId: ME, amount: 2000 },
            { memberId: SAM, amount: 2000 },
          ],
        },
      ],
    });
    expect(body.lines[0]?.split).toBeUndefined();
    // A category the person chooses files the line whole there.
    expect(
      linePartsOf(costco, check, { ...NONE, categories: new Map([[1, HOUSEHOLD]]) }),
    ).toBeNull();
  });

  it("BUD-9: files a line by a merchant the person picked in place of the check's, and learns its payee", () => {
    const picked = filingOf({
      id: LANDLORD,
      name: "Landlord",
      archived: false,
      aliases: [],
      parts: [{ categoryId: RENT, share: 10_000 }],
      split: null,
    });
    const choices = { ...NONE, picked: new Map([[1, picked]]) };
    const unmatched: LineCheck = { imported: false, similar: null, merchant: null };
    expect(categoryOf(line(1, -95_000n), unmatched, choices)).toBe(RENT);
    const body = importBody({
      account: { name: "Current account" },
      mapping: {
        headerRow: 0,
        date: 0,
        dateFormat: "DD/MM/YYYY",
        payee: 1,
        note: null,
        amount: { kind: "signed", column: 2, spending: "negative" },
        decimal: ".",
      },
      fileName: "rent.csv",
      lines: [line(1, -95_000n, "MR LANDLORD")],
      occurrences: [0],
      checks: [unmatched],
      choices,
      kinds: new Map([[RENT, "expense" as const]]),
      payerId: ME,
    });
    expect(body.lines[0]).toMatchObject({
      categoryId: RENT,
      merchantId: LANDLORD,
      learnAlias: true,
    });
  });
});
