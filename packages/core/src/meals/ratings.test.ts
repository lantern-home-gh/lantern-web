// ratings.test.ts: a recipe's rating from its active members' stars: the average to one decimal, the count, and the
// reader's own.

import { describe, expect, it } from "vitest";
import { NO_RATING, summarizeRatings } from "./ratings";

describe("summarizeRatings", () => {
  // #1804: each member rates a recipe; the household sees the average.
  it("MEAL-3: averages to one decimal and counts who rated", () => {
    const ratings = [
      { memberId: "alex", stars: 5 },
      { memberId: "sam", stars: 4 },
      { memberId: "maya", stars: 4 },
    ];
    expect(summarizeRatings(ratings, null)).toEqual({ average: 4.3, count: 3, mine: null });
    expect(summarizeRatings(ratings, "sam")).toEqual({ average: 4.3, count: 3, mine: 4 });
  });

  it("gives the reader no stars of their own until they rate, and none at all with no ratings", () => {
    expect(summarizeRatings([{ memberId: "alex", stars: 2 }], "leo").mine).toBeNull();
    expect(summarizeRatings([], "leo")).toEqual(NO_RATING);
  });

  it("rounds a half up, as the screens show it", () => {
    const ratings = [
      { memberId: "alex", stars: 4 },
      { memberId: "sam", stars: 3 },
      { memberId: "maya", stars: 3 },
      { memberId: "leo", stars: 3 },
    ];
    expect(summarizeRatings(ratings, null).average).toBe(3.3);
    expect(summarizeRatings(ratings.slice(0, 2), null).average).toBe(3.5);
  });
});
