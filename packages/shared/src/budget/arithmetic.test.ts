// arithmetic.test.ts: the amount fields' arithmetic: spreadsheet-style cells read exactly, rounded once, and anything
// that isn't arithmetic refused rather than run.

import { describe, expect, it } from "vitest";
import { evaluateArithmetic, MAX_MINOR } from "./arithmetic";

const EN = { group: ",", digits: 2 };
const DE = { group: ".", digits: 2 };
const FR = { group: " ", digits: 2 };

/**
 * The minor units a text reads as, or the failure.
 *
 * @param text - What was typed.
 * @param options - The separators and digits; English and two digits unless given.
 * @returns The minor units as a number, or the failure's code.
 */
function read(text: string, options = EN): number | string {
  const result = evaluateArithmetic(text, options);
  return result.ok ? Number(result.minor) : result.failure;
}

describe("BUD-2: evaluateArithmetic", () => {
  it("reads a spreadsheet's cells exactly, rounding once at the end", () => {
    // 12.93 + 8.3333… = 21.2633…, one rounding, not two.
    expect(read("12.93+100/12")).toBe(2126);
    expect(read("1200/12")).toBe(10000);
    expect(read("(45.50 + 30) * 2")).toBe(15100);
    expect(read("0.1+0.2")).toBe(30);
    expect(read("2 - 3 * 4")).toBe(-1000);
    expect(read("10/3*3")).toBe(1000);
  });

  it("rounds half away from zero", () => {
    expect(read("0.005")).toBe(1);
    expect(read("-0.005")).toBe(-1);
    expect(read("0.0049")).toBe(0);
    expect(read("1/8", { group: ",", digits: 0 })).toBe(0);
    expect(read("5/2", { group: ",", digits: 0 })).toBe(3);
  });

  it("tells a plain amount from arithmetic, a sign alone being plain", () => {
    expect(evaluateArithmetic("42.50", EN)).toEqual({ ok: true, minor: 4250n, arithmetic: false });
    expect(evaluateArithmetic("-42.50", EN)).toEqual({
      ok: true,
      minor: -4250n,
      arithmetic: false,
    });
    expect(evaluateArithmetic("40+2.5", EN)).toEqual({ ok: true, minor: 4250n, arithmetic: true });
    expect(evaluateArithmetic("-40-2.5", EN)).toEqual({
      ok: true,
      minor: -4250n,
      arithmetic: true,
    });
  });

  it("reads groups only before three digits, and either mark as the decimal otherwise", () => {
    expect(read("1,234.50")).toBe(123450);
    expect(read("12,93")).toBe(1293);
    expect(read("1.234,50", DE)).toBe(123450);
    expect(read("12.93", DE)).toBe(1293);
    expect(read("1.234", DE)).toBe(123400);
    expect(read("1 234,5", FR)).toBe(123450);
    expect(read("1 234,5 + 1", FR)).toBe(123550);
    expect(read(".5")).toBe(50);
  });

  it("takes the operators phones type", () => {
    expect(read("10 × 3")).toBe(3000);
    expect(read("10 ÷ 4")).toBe(250);
    expect(read("−5")).toBe(-500);
  });

  it("refuses anything that isn't arithmetic on numbers", () => {
    expect(read("")).toBe("empty");
    expect(read("   ")).toBe("empty");
    for (const text of [
      "12a",
      "1+",
      "(1+2",
      "1+2)",
      "alert(1)",
      "2**3",
      "1e5",
      "Math.PI",
      "1 2",
      "1,,2",
    ]) {
      expect(read(text), text).toBe("invalid");
    }
  });

  it("refuses division by zero and amounts too large to keep", () => {
    expect(read("1/0")).toBe("divide_by_zero");
    expect(read("1/(2-2)")).toBe("divide_by_zero");
    expect(read(String(MAX_MINOR))).toBe("too_large");
    expect(read("1".repeat(201))).toBe("too_large");
  });
});
