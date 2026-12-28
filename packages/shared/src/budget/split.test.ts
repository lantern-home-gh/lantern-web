// split.test.ts: a split's shares for Equally, Amounts, and %, the odd cent to the payer, always adding up to the total.

import { describe, expect, it } from "vitest";
import { workOutSplit } from "./split";

const PAYER = "jo";

/**
 * The shares of a split as plain numbers, the payer's first.
 *
 * @param split - The worked-out split.
 * @param split.parts - Its shares.
 * @returns Each share's member and amount.
 */
function shares({ parts }: { parts: { memberId: string; amount: bigint }[] }) {
  return parts.map((part) => [part.memberId, Number(part.amount)]);
}

describe("BUD-4: workOutSplit", () => {
  it("splits equally, the payer taking the odd cent, refunds too", () => {
    expect(shares(workOutSplit(20_001n, PAYER, ["sam"], "equal"))).toEqual([
      ["jo", 10_001],
      ["sam", 10_000],
    ]);
    expect(shares(workOutSplit(10_000n, PAYER, ["sam", "ash"], "equal"))).toEqual([
      ["jo", 3_334],
      ["sam", 3_333],
      ["ash", 3_333],
    ]);
    expect(shares(workOutSplit(-20_001n, PAYER, ["sam"], "equal"))).toEqual([
      ["jo", -10_001],
      ["sam", -10_000],
    ]);
  });

  it("takes the others' amounts and gives the payer the rest", () => {
    const split = workOutSplit(20_000n, PAYER, ["sam"], "amounts", { sam: 7_500n });
    expect(shares(split)).toEqual([
      ["jo", 12_500],
      ["sam", 7_500],
    ]);
    expect(split.valid).toBe(true);
    // More than the total for the others leaves the payer below zero: flagged.
    expect(workOutSplit(20_000n, PAYER, ["sam"], "amounts", { sam: 25_000n }).valid).toBe(false);
  });

  it("works out percentages to the minor unit, rounding half away from zero", () => {
    expect(shares(workOutSplit(10_001n, PAYER, ["sam"], "percent", { sam: 50 }))).toEqual([
      ["jo", 5_000],
      ["sam", 5_001],
    ]);
    expect(
      shares(workOutSplit(10_000n, PAYER, ["sam", "ash"], "percent", { sam: 33.33, ash: 33.33 })),
    ).toEqual([
      ["jo", 3_334],
      ["sam", 3_333],
      ["ash", 3_333],
    ]);
  });

  it("always adds up to the total, and leaves the payer out of the others", () => {
    const split = workOutSplit(12_345n, PAYER, ["sam", PAYER, "ash"], "equal");
    expect(split.parts.map((part) => part.memberId)).toEqual(["jo", "sam", "ash"]);
    expect(split.parts.reduce((sum, part) => sum + part.amount, 0n)).toBe(12_345n);
    // Nobody to split with: the whole is the payer's.
    expect(shares(workOutSplit(500n, PAYER, [], "equal"))).toEqual([["jo", 500]]);
  });
});
