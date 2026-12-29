// budget-glance.test.ts: the This month card's last entry, the categories over budget in its short line, and the pace
// line: the points, the summary, and the words for when something was entered.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  enteredWhen,
  lastEntryOf,
  overNames,
  paceLine,
  paceSummary,
  type PaceWords,
} from "./budget-glance";

const day = (text: string) => Temporal.PlainDate.from(text);
const money = (minor: number) => `£${String(minor / 100)}`;
const words: PaceWords = (key, values) =>
  key === "paceSummary"
    ? `Spent ${values.spent} of ${values.planned} planned, ${String(values.percent)}%, with ${String(values.gone)}% of the month gone.`
    : `Spent ${values.spent} with nothing planned, ${String(values.gone)}% of the month gone.`;

const drawn = new Set(["food", "travel"]);

describe("paceLine", () => {
  // #1821: spending so far against a straight line to the month's plan shows whether it's ahead of the pace.
  it("DASH-3: adds up the drawn categories' spending day by day to today, against a straight line to the plan", () => {
    const pace = paceLine(
      [
        { date: day("2031-04-02"), categoryId: "food", amount: 3000 },
        { date: day("2031-04-02"), categoryId: "travel", amount: 1000 },
        // Left out of the charts, or income: not drawn.
        { date: day("2031-04-03"), categoryId: "rent", amount: 120_000 },
        { date: day("2031-04-05"), categoryId: "food", amount: -500 },
        // Dated after today: on the line from its day, not yet.
        { date: day("2031-04-20"), categoryId: "food", amount: 9000 },
      ],
      drawn,
      30_000,
      day("2031-04-06"),
    );
    expect(pace.points).toHaveLength(31);
    expect(pace.points.slice(0, 7).map((point) => point.spent)).toEqual([
      0, 0, 4000, 4000, 4000, 3500, 3500,
    ]);
    expect(pace.points[7]?.spent).toBeNull();
    expect(pace.points.map((point) => point.plan).filter((_, index) => index % 15 === 0)).toEqual([
      0, 15_000, 30_000,
    ]);
    expect(pace).toMatchObject({ spent: 3500, planned: 30_000, monthGone: 0.2 });
  });

  it("DASH-3: draws no pace without a plan", () => {
    const pace = paceLine(
      [{ date: day("2031-04-01"), categoryId: "food", amount: 700 }],
      drawn,
      0,
      day("2031-04-10"),
    );
    expect(pace.points.every((point) => point.plan === null)).toBe(true);
    expect(pace.spent).toBe(700);
  });

  it("DASH-3: on the month's first day, has the start and today, and nothing spent stays at zero", () => {
    const pace = paceLine([], drawn, 31_000, day("2031-05-01"));
    expect(pace.points.filter((point) => point.spent !== null)).toEqual([
      { day: 0, spent: 0, plan: 0 },
      { day: 1, spent: 0, plan: 1000 },
    ]);
    expect(pace.monthGone).toBeCloseTo(1 / 31);
  });
});

describe("paceSummary", () => {
  it("DASH-3: says what was spent of the plan and how much of the month is gone", () => {
    const pace = paceLine(
      [{ date: day("2031-04-03"), categoryId: "food", amount: 124_000 }],
      drawn,
      200_000,
      day("2031-04-15"),
    );
    expect(paceSummary(pace, money, words)).toBe(
      "Spent £1240 of £2000 planned, 62%, with 50% of the month gone.",
    );
  });

  it("DASH-3: goes past 100% for spending over the plan", () => {
    const pace = paceLine(
      [{ date: day("2031-04-03"), categoryId: "food", amount: 30_000 }],
      drawn,
      20_000,
      day("2031-04-06"),
    );
    expect(paceSummary(pace, money, words)).toBe(
      "Spent £300 of £200 planned, 150%, with 20% of the month gone.",
    );
  });

  it("DASH-3: says nothing was planned, and nothing spent as zero", () => {
    expect(paceSummary(paceLine([], drawn, 0, day("2031-04-01")), money, words)).toBe(
      "Spent £0 with nothing planned, 3% of the month gone.",
    );
  });
});

describe("the last entry", () => {
  const now = Temporal.Instant.from("2031-04-10T20:00:00Z");

  it("DASH-3: counts days on the household's clock, in the locale's words", () => {
    const today = day("2031-04-10");
    const when = (at: string) =>
      enteredWhen(Temporal.Instant.from(at), today, "Europe/London", "en-GB");
    expect(when("2031-04-10T07:00:00Z")).toBe("today");
    // 23:30 in London on the 9th, though under a day before now.
    expect(when("2031-04-09T22:30:00Z")).toBe("yesterday");
    expect(when("2031-04-07T12:00:00Z")).toBe("3 days ago");
    expect(when("2031-04-11T01:00:00Z")).toBe("today");
  });

  it("DASH-3: is an add still waiting, entered just now, before the server's", () => {
    const server = { enteredAt: Temporal.Instant.from("2031-04-01T09:00:00Z"), payee: "Tesco" };
    expect(lastEntryOf(server, [], now)).toBe(server);
    expect(lastEntryOf(null, [], now)).toBeNull();
    expect(lastEntryOf(undefined, [], now)).toBeUndefined();
    expect(lastEntryOf(server, ["Bakery", null], now)).toEqual({ enteredAt: now, payee: null });
    expect(lastEntryOf(null, ["Bakery"], now)).toEqual({ enteredAt: now, payee: "Bakery" });
  });
});

describe("overNames", () => {
  const more = (count: number) => `${String(count)} more`;

  // #2094: seven categories over budget took three lines of the card on a phone.
  it("BUD-6: names the two furthest over and counts the rest", () => {
    expect(overNames(["Shopping", "Travel", "Pets", "Gifts", "Internet"], more, "en")).toBe(
      "Shopping, Travel, and 3 more",
    );
  });

  it("BUD-6: names a third rather than saying 1 more", () => {
    expect(overNames(["Shopping", "Travel", "Pets"], more, "en")).toBe(
      "Shopping, Travel, and Pets",
    );
    expect(overNames(["Shopping"], more, "en")).toBe("Shopping");
  });
});
