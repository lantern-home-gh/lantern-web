// chart-left-out.test.ts: the words a budget chart adds for the categories it left out: the names joined as the locale
// joins a list, after the chart's own summary.

import { describe, expect, it } from "vitest";
import { leftOutSentence, withLeftOut } from "./chart-left-out";

const sentence = ({ names, count }: { names: string; count: number }) =>
  `${names} ${count === 1 ? "is" : "are"} left out of this chart.`;

describe("leftOutSentence", () => {
  // #1820: a chart says what it doesn't draw, so nobody reads the bars as the whole budget.
  it("BUD-6: names one category, or several joined as the locale joins a list", () => {
    expect(leftOutSentence(["Rent or mortgage"], "en-GB", sentence)).toBe(
      "Rent or mortgage is left out of this chart.",
    );
    expect(leftOutSentence(["Rent", "Travel", "Gifts"], "en-GB", sentence)).toBe(
      "Rent, Travel and Gifts are left out of this chart.",
    );
    expect(leftOutSentence(["Rent", "Travel"], "en-US", sentence)).toBe(
      "Rent and Travel are left out of this chart.",
    );
  });

  it("says nothing when nothing was left out", () => {
    expect(leftOutSentence([], "en-GB", sentence)).toBeNull();
  });
});

describe("withLeftOut", () => {
  it("BUD-6: follows the chart's summary with the sentence, or leaves the summary as it is", () => {
    expect(withLeftOut("Planned against actual.", "Rent is left out of this chart.")).toBe(
      "Planned against actual. Rent is left out of this chart.",
    );
    expect(withLeftOut("Planned against actual.", null)).toBe("Planned against actual.");
  });
});
