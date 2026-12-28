// hour-labels.test.ts: the time grid's hour labels, which name each line's wall-clock hour whatever the day's clocks
// do.

import { describe, expect, it } from "vitest";
import { hourLabels } from "./hour-labels";

/**
 * A label with its spaces made plain, since ICU puts a narrow no-break space before AM and PM.
 *
 * @param label - The label.
 * @returns The label with ordinary spaces.
 */
const plain = (label: string | undefined) => label?.replace(/\s/gu, " ");

describe("hourLabels", () => {
  it("labels every hour after midnight, in 12 or 24 hours", () => {
    const twelve = hourLabels("en-US", "h12");
    expect(twelve).toHaveLength(24);
    expect(twelve[0]).toBe("");
    expect(plain(twelve[1])).toBe("1 AM");
    expect(plain(twelve[12])).toBe("12 PM");
    expect(plain(twelve[23])).toBe("11 PM");
    const twentyFour = hourLabels("en-GB", "h24");
    expect(twentyFour[9]).toBe("09");
    expect(twentyFour[23]).toBe("23");
  });

  // On a spring-forward day the 2 AM line read "3 AM", since the labels were that day's hours in the household's zone,
  // and that day has no 2 AM (#1345). Every line now has a label of its own.
  it("names the 2 AM line 2 AM and repeats no hour", () => {
    const labels = hourLabels("en-US", "h12");
    expect(plain(labels[2])).toBe("2 AM");
    expect(plain(labels[3])).toBe("3 AM");
    expect(new Set(labels.slice(1)).size).toBe(23);
  });
});
