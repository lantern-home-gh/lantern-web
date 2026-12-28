// source.test.ts: the helpers a recipe box's readers share: servings, minutes, ratings, links, tags, and lines from
// their parts, each kept to what Lantern stores.

import { describe, expect, it } from "vitest";
import { lineOf, linkOf, minutesOf, ratingOf, servingsOf, tagsOf } from "./source";

describe("recipe box helpers", () => {
  it("MEAL-3: keeps numbers to Lantern's ranges, and leaves out the rest", () => {
    expect([servingsOf(4.4), servingsOf(0), servingsOf(101), servingsOf(null)]).toEqual([
      4,
      null,
      null,
      null,
    ]);
    expect([minutesOf(12.6), minutesOf(0), minutesOf(20_000)]).toEqual([13, null, null]);
    expect([ratingOf(3.5), ratingOf(0), ratingOf(undefined)]).toEqual([4, null, null]);
  });

  it("MEAL-3: keeps only web links, at most eight tags once each, and lines from their parts", () => {
    expect(linkOf(" https://example.com/a ")).toBe("https://example.com/a");
    expect([linkOf("javascript:alert(1)"), linkOf(""), linkOf(null)]).toEqual([null, null, null]);
    expect(
      tagsOf(["Soup", "soup", " ", "x".repeat(40), "a", "b", "c", "d", "e", "f", "g"]),
    ).toEqual(["Soup", "x".repeat(30), "a", "b", "c", "d", "e", "f"]);
    expect(lineOf({ amount: 1.5, unit: "cup", food: "flour", note: "sifted" })).toBe(
      "1.5 cup flour, sifted",
    );
    expect(lineOf({ amount: 0, food: "salt" })).toBe("salt");
    expect(lineOf({})).toBe("");
  });
});
