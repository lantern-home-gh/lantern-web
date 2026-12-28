// review-draft.test.ts: an AI import's review as edited: everything chosen to begin with, and Add's body naming only
// the chosen proposals, each with its index, held back while one chosen lacks what it needs.

import { Temporal, type Proposals } from "@app/shared";
import { describe, expect, it } from "vitest";
import { applyBodyOf, draftOf, partsLeft, type ReviewedPart } from "./review-draft";

const LIST = "0190f3a0-0000-7000-8000-00000000b001";
const SLOT = "0190f3a0-0000-7000-8000-00000000c001";
const PROPOSALS: Proposals = {
  events: [
    {
      title: "Trip",
      date: Temporal.PlainDate.from("2026-11-12"),
      startTime: "09:00",
      endDate: null,
      endTime: null,
      rrule: null,
      location: null,
      notes: null,
      memberIds: [],
    },
  ],
  listItems: [
    { text: "Plates", listId: LIST },
    { text: "Napkins", listId: null },
  ],
  meals: [{ date: Temporal.PlainDate.from("2026-11-12"), slotId: SLOT, text: "Sandwiches" }],
  spending: [],
};

describe("draftOf", () => {
  it("AI-4: starts with every proposal chosen, as proposed, by its index", () => {
    const draft = draftOf(PROPOSALS);
    expect(draft.listItems.map(({ index, chosen }) => ({ index, chosen }))).toEqual([
      { index: 0, chosen: true },
      { index: 1, chosen: true },
    ]);
  });
});

describe("applyBodyOf", () => {
  it("AI-4: waits while a chosen item has no list, then sends only the chosen, with their indexes", () => {
    const draft = draftOf(PROPOSALS);
    expect(applyBodyOf(draft)).toBeNull();
    // Leaving Napkins out lets it go; an event left out goes nowhere.
    const chosen = {
      ...draft,
      events: draft.events.map((entry) => ({ ...entry, chosen: false })),
      listItems: draft.listItems.map((entry) =>
        entry.index === 1 ? { ...entry, chosen: false } : entry,
      ),
    };
    expect(applyBodyOf(chosen)).toEqual({
      events: [],
      listItems: [{ text: "Plates", listId: LIST, index: 0 }],
      meals: [
        { date: Temporal.PlainDate.from("2026-11-12"), slotId: SLOT, text: "Sandwiches", index: 0 },
      ],
      spending: [],
    });
  });

  it("BUD-8: holds a receipt back without a category or with an amount that doesn't hold, then sends its split", () => {
    const SAM = "0190f3a0-0000-7000-8000-00000000d001";
    const ALEX = "0190f3a0-0000-7000-8000-00000000d002";
    const GROCERIES = "0190f3a0-0000-7000-8000-00000000e001";
    const spent = {
      payee: "Warehouse club",
      date: Temporal.PlainDate.from("2031-03-02"),
      amount: 6_794,
      categoryId: null,
      parts: [],
    };
    const base = draftOf({ events: [], listItems: [], meals: [], spending: [spent] });
    expect(applyBodyOf(base)).toBeNull();
    const filed = {
      ...base,
      spending: base.spending.map((entry) => ({
        ...entry,
        proposal: { ...entry.proposal, categoryId: GROCERIES },
      })),
    };
    expect(
      applyBodyOf({
        ...filed,
        spending: filed.spending.map((entry) => ({ ...entry, invalid: true })),
      }),
    ).toBeNull();
    const split = [
      { memberId: SAM, amount: 3_397 },
      { memberId: ALEX, amount: 3_397 },
    ];
    expect(
      applyBodyOf({ ...filed, spending: filed.spending.map((entry) => ({ ...entry, split })) })
        ?.spending,
    ).toEqual([
      {
        payee: spent.payee,
        date: spent.date,
        amount: spent.amount,
        categoryId: GROCERIES,
        index: 0,
        split,
      },
    ]);
    // Left out, it's neither sent nor waited for.
    expect(
      applyBodyOf({
        ...base,
        spending: base.spending.map((entry) => ({ ...entry, chosen: false })),
      })?.spending,
    ).toEqual([]);
  });

  it("AI-4: sends the second item by its own index once its list is chosen", () => {
    const draft = draftOf(PROPOSALS);
    const listed = {
      ...draft,
      listItems: draft.listItems.map((entry) =>
        entry.index === 1 ? { ...entry, proposal: { ...entry.proposal, listId: LIST } } : entry,
      ),
    };
    expect(applyBodyOf(listed)?.listItems.map((item) => item.index)).toEqual([0, 1]);
  });
});

// #1775: a receipt split across categories is a transaction per part, so Add waits until every part has its category
// and amount and they come to the receipt's total.
describe("a split receipt", () => {
  const FOOD = "0190f3a0-0000-7000-8000-00000000e001";
  const HOME = "0190f3a0-0000-7000-8000-00000000e002";
  const SAM = "0190f3a0-0000-7000-8000-00000000d001";
  const FOOD_PART = { categoryId: FOOD, amount: 4_484 };
  const HOME_PART = { categoryId: HOME, amount: 2_310 };
  const spent = {
    payee: "Warehouse club",
    date: Temporal.PlainDate.from("2031-03-02"),
    amount: 6_794,
    categoryId: FOOD,
    parts: [FOOD_PART, HOME_PART],
  };
  const draft = draftOf({ events: [], listItems: [], meals: [], spending: [spent] });
  const withParts = (parts: ReviewedPart[]) => ({
    ...draft,
    spending: draft.spending.map((entry) => ({ ...entry, parts })),
  });
  const leftOf = (edited: ReturnType<typeof withParts>) =>
    edited.spending.map((entry) => partsLeft(entry))[0];

  it("starts with the parts the model gave, and sends each with its own split", () => {
    expect(draft.spending[0]?.parts).toEqual(spent.parts);
    const split = [{ memberId: SAM, amount: 1_155 }];
    expect(applyBodyOf(withParts([FOOD_PART, { ...HOME_PART, split }]))?.spending).toEqual([
      {
        payee: spent.payee,
        date: spent.date,
        amount: spent.amount,
        index: 0,
        parts: [
          { categoryId: FOOD, amount: 4_484 },
          { categoryId: HOME, amount: 2_310, split },
        ],
      },
    ]);
  });

  it("waits while the parts don't come to the total, a part has no category or amount, or its split doesn't hold", () => {
    const short = withParts([FOOD_PART, { categoryId: HOME, amount: 2_000 }]);
    expect(leftOf(short)).toBe(310);
    expect(applyBodyOf(short)).toBeNull();
    const over = withParts([FOOD_PART, { categoryId: HOME, amount: 3_000 }]);
    expect(leftOf(over)).toBe(-690);
    expect(applyBodyOf(over)).toBeNull();
    expect(applyBodyOf(withParts([FOOD_PART, { categoryId: null, amount: 2_310 }]))).toBeNull();
    expect(applyBodyOf(withParts([FOOD_PART, { categoryId: HOME, amount: null }]))).toBeNull();
    expect(applyBodyOf(withParts([FOOD_PART, { ...HOME_PART, invalid: true }]))).toBeNull();
  });

  it("sends a receipt down to one part as one category, as before", () => {
    const one = {
      ...draft,
      spending: draft.spending.map((entry) => ({ ...entry, parts: undefined })),
    };
    expect(applyBodyOf(one)?.spending[0]).toMatchObject({ categoryId: FOOD, amount: 6_794 });
    expect(applyBodyOf(one)?.spending[0]).not.toHaveProperty("parts");
  });
});
