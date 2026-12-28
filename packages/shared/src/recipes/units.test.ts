// units.test.ts: the unit table and quantity maths: which units add together, conversions, the unit an amount is shown
// in, scaling, and formatting with fractions or decimals.

import { describe, expect, it } from "vitest";
import {
  UNIT_CODES,
  amountText,
  bestUnit,
  compatible,
  convert,
  formatQuantity,
  scaleQuantity,
  unitCodeSchema,
  unitCount,
  type UnitCode,
} from "./units";

describe("compatible", () => {
  it.each<[UnitCode, UnitCode, boolean]>([
    ["g", "kg", true],
    ["oz", "g", true],
    ["cup", "ml", true],
    ["tbsp", "tsp", true],
    ["can", "can", true],
    ["clove", "head", false],
    ["can", "g", false],
    // Volume never becomes mass: that would need each ingredient's density.
    ["cup", "g", false],
    ["ml", "kg", false],
  ])("MEAL-4: %s with %s is %s", (from, to, expected) => {
    expect(compatible(from, to)).toBe(expected);
    expect(compatible(to, from)).toBe(expected);
  });
});

describe("convert", () => {
  it.each<[number, UnitCode, UnitCode, number]>([
    [1, "kg", "g", 1000],
    [1, "lb", "g", 453.592],
    [16, "oz", "lb", 1],
    [2, "cup", "ml", 473.176],
    [3, "tsp", "tbsp", 1],
    [1, "gallon", "quart", 4],
    [250, "ml", "l", 0.25],
    [2, "can", "can", 2],
  ])("MEAL-4: %s %s is %s %s", (qty, from, to, expected) => {
    expect(convert(qty, from, to)).toBeCloseTo(expected, 3);
  });

  it("refuses units that don't convert", () => {
    expect(convert(1, "cup", "g")).toBeNull();
    expect(convert(1, "clove", "bunch")).toBeNull();
  });
});

describe("bestUnit", () => {
  it.each<[number, "mass" | "volume", "metric" | "imperial", number, UnitCode]>([
    [500, "mass", "metric", 500, "g"],
    [1500, "mass", "metric", 1.5, "kg"],
    [0.5, "mass", "metric", 0.5, "g"],
    [453.592, "mass", "imperial", 1, "lb"],
    [113.398, "mass", "imperial", 4, "oz"],
    [750, "volume", "metric", 750, "ml"],
    [2000, "volume", "metric", 2, "l"],
    [14.7868, "volume", "imperial", 1, "tbsp"],
    // Three teaspoons are a tablespoon, though rounding makes it 0.99999.
    [3 * 4.92892, "volume", "imperial", 1, "tbsp"],
    [473.176, "volume", "imperial", 2, "cup"],
    [2.5, "volume", "imperial", 0.507, "tsp"],
  ])("MEAL-4: %s base %s in %s is %s %s", (base, kind, system, qty, unit) => {
    const best = bestUnit(base, kind, system);
    expect(best.unit).toBe(unit);
    expect(best.qty).toBeCloseTo(qty, 2);
  });
});

describe("scaleQuantity", () => {
  it("MEAL-3: scales a quantity and a range, and leaves none alone", () => {
    expect(scaleQuantity(2, null, 1.5)).toEqual({ qty: 3, qtyMax: null });
    expect(scaleQuantity(2, 3, 2)).toEqual({ qty: 4, qtyMax: 6 });
    expect(scaleQuantity(null, null, 2)).toEqual({ qty: null, qtyMax: null });
  });
});

describe("formatQuantity", () => {
  it.each<[number | null, number | null, UnitCode | null, string, string]>([
    [0.5, null, "cup", "en", "½"],
    [1.5, null, "can", "en", "1½"],
    [0.333, null, "tsp", "en", "⅓"],
    [0.67, null, "cup", "en", "⅔"],
    [2.25, null, null, "en", "2¼"],
    [0.125, null, "tsp", "en", "⅛"],
    // 0.99 is close enough to 1 to read as 1; 0.3 isn't close to a fraction, so it stays a decimal.
    [0.99, null, "cup", "en", "1"],
    [0.3, null, "cup", "en", "0.3"],
    [1.5, null, "kg", "en-GB", "1.5"],
    [1.5, null, "kg", "de", "1,5"],
    [333.333, null, "g", "en-GB", "333.33"],
    [2, 3, "clove", "en", "2–3"],
    [0.5, 1, "cup", "en", "½–1"],
    [2, 2, null, "en", "2"],
    [null, null, "cup", "en", ""],
  ])("MEAL-3: %s (to %s) %s in %s reads %s", (qty, qtyMax, unit, locale, expected) => {
    expect(formatQuantity(qty, qtyMax, unit, locale)).toBe(expected);
  });
});

describe("unitCodeSchema", () => {
  it("accepts every code in the table and nothing else", () => {
    for (const code of UNIT_CODES) expect(unitCodeSchema.parse(code)).toBe(code);
    expect(unitCodeSchema.safeParse("cups").success).toBe(false);
  });
});

describe("unitCount and amountText", () => {
  it("agrees with a range's top, and reads a fraction of one as one", () => {
    expect(unitCount(2, 3)).toBe(3);
    expect(unitCount(0.5, null)).toBe(1);
    expect(unitCount(1, null)).toBe(1);
    expect(unitCount(4, null)).toBe(4);
    expect(unitCount(null, null)).toBe(1);
  });

  // #413: the number and the unit are one piece on screen, so "4 cloves" never wraps between them.
  it("joins an amount and its unit with a no-break space, and shows either alone", () => {
    expect(amountText("4", "cloves")).toBe("4\u00a0cloves");
    expect(amountText("2–3", "cloves")).toBe("2–3\u00a0cloves");
    expect(amountText("6", null)).toBe("6");
    expect(amountText("", "pinch")).toBe("pinch");
    expect(amountText("", null)).toBe("");
  });
});
