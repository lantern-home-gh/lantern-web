// chart-choice.test.ts: the category chart's choice is remembered per page, reads as Bar for anything else, and
// survives storage that throws.

import { describe, expect, it } from "vitest";
import { readChartChoice, writeChartChoice } from "./chart-choice";

/**
 * Storage in memory.
 *
 * @returns It, with what it holds.
 */
function memory() {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => {
      held.set(key, value);
    },
  };
}

/** Storage that refuses, as a private window's may. */
const refusing = {
  getItem: (): string | null => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
};

describe("the category chart's choice", () => {
  it("BUD-6: starts on Bar and keeps each page's choice apart", () => {
    const storage = memory();
    expect(readChartChoice("month", storage)).toBe("bar");
    writeChartChoice("month", "sankey", storage);
    writeChartChoice("year", "pie", storage);
    expect(readChartChoice("month", storage)).toBe("sankey");
    expect(readChartChoice("year", storage)).toBe("pie");
  });

  it("BUD-6: reads anything else stored as Bar", () => {
    const storage = memory();
    storage.held.set("lantern.budget-chart.month", "radar");
    expect(readChartChoice("month", storage)).toBe("bar");
  });

  it("BUD-6: reads Bar and writes nothing when storage throws, without throwing itself", () => {
    expect(readChartChoice("year", refusing)).toBe("bar");
    expect(() => {
      writeChartChoice("year", "pie", refusing);
    }).not.toThrow();
  });
});
