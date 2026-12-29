// budget-card-parts.test.ts: the This month card's choice of parts is kept for each adult, reads leniently, and
// survives storage that throws.

import { describe, expect, it } from "vitest";
import { DEFAULT_PARTS, partsFrom, readCardParts, writeCardParts } from "./budget-card-parts";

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

describe("the This month card's parts", () => {
  // #2094: Earned is offered, not forced on the cards people already have.
  it("BUD-6: starts with everything it showed before and Earned off", () => {
    expect(readCardParts("alex", memory())).toEqual(DEFAULT_PARTS);
    expect(DEFAULT_PARTS.earned).toBe(false);
  });

  it("BUD-6: keeps each adult's choice apart on a shared device", () => {
    const storage = memory();
    writeCardParts("alex", { ...DEFAULT_PARTS, earned: true, chart: false }, storage);
    expect(readCardParts("alex", storage)).toEqual({
      ...DEFAULT_PARTS,
      earned: true,
      chart: false,
    });
    expect(readCardParts("sam", storage)).toEqual(DEFAULT_PARTS);
  });

  // A part added in a later version takes its default; a part this one dropped, or a value that isn't a switch, is
  // ignored, and so is anything that isn't JSON.
  it("BUD-6: reads a stored choice part by part", () => {
    expect(partsFrom('{"earned":true,"later":false,"over":"no"}')).toEqual({
      ...DEFAULT_PARTS,
      earned: true,
    });
    expect(partsFrom("not json")).toEqual(DEFAULT_PARTS);
    expect(partsFrom("[true]")).toEqual(DEFAULT_PARTS);
  });

  it("BUD-6: shows the card as it starts when storage refuses", () => {
    expect(readCardParts("alex", refusing)).toEqual(DEFAULT_PARTS);
    expect(() => {
      writeCardParts("alex", { ...DEFAULT_PARTS, earned: true }, refusing);
    }).not.toThrow();
  });
});
