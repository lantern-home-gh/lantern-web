// split.ts: a cost split between adults: each one's share worked out for Equally, Amounts, or %, the payer taking the
// odd cent and whatever the others' amounts leave, so the shares always add up to the total.

// The browser works the split out as it's typed and sends the amounts; the server only checks they add up (BUD-4).
// Amounts are bigint minor units, so nothing is lost to floating point.

/** How a split is entered: equal shares, each other adult's amount, or each other adult's percentage. */
export type SplitMode = "equal" | "amounts" | "percent";

/** One adult's share, in minor units with the total's sign. */
export interface SplitPart {
  readonly memberId: string;
  readonly amount: bigint;
}

/** A worked-out split: every adult's share, the payer's first, and whether it holds. */
export interface WorkedSplit {
  readonly parts: SplitPart[];
  /** False when the others' shares come to more than the total, leaving the payer the other way round from it. */
  readonly valid: boolean;
}

/**
 * Works out a split (BUD-4).
 *
 * @param total - The total, in minor units; negative for a refund.
 * @param payerId - Who paid, who takes the rest.
 * @param others - The other adults it's split with, in the order shown.
 * @param mode - How it's entered.
 * @param entered - For Amounts, each other adult's amount in minor units; for %, each one's percentage. Missing ones
 *   count as nothing.
 * @returns Every share, the payer's first: for Equally the total divided evenly with the odd cents to the payer; for
 *   Amounts and % the others' as entered (a percentage rounded half away from zero) and the payer the rest.
 */
export function workOutSplit(
  total: bigint,
  payerId: string,
  others: readonly string[],
  mode: SplitMode,
  entered: Readonly<Record<string, bigint | number>> = {},
): WorkedSplit {
  const people = others.filter((memberId) => memberId !== payerId);
  const theirs = people.map((memberId) => ({
    memberId,
    amount: shareOf(total, people.length + 1, mode, entered[memberId]),
  }));
  const rest = theirs.reduce((left, part) => left - part.amount, total);
  return {
    parts: [{ memberId: payerId, amount: rest }, ...theirs],
    valid: rest * total >= 0n,
  };
}

/**
 * One other adult's share.
 *
 * @param total - The total.
 * @param count - How many share it, the payer included.
 * @param mode - How it's entered.
 * @param entered - Their amount or percentage, if entered.
 * @returns The share: for Equally the total over the count, rounded toward zero so the remainder is the payer's.
 */
function shareOf(
  total: bigint,
  count: number,
  mode: SplitMode,
  entered: bigint | number | undefined,
): bigint {
  switch (mode) {
    case "equal":
      return total / BigInt(count);
    case "amounts":
      return typeof entered === "bigint" ? entered : BigInt(Math.trunc(entered ?? 0));
    case "percent": {
      // A percentage to two decimals, as a whole number of hundredths, so the product stays exact.
      const hundredths = BigInt(Math.round(Number(entered ?? 0) * 100));
      return roundHalfAway(total * hundredths, 10_000n);
    }
  }
}

/**
 * Divides and rounds half away from zero, as money is rounded.
 *
 * @param n - The numerator.
 * @param d - The denominator, above zero.
 * @returns The rounded quotient.
 */
function roundHalfAway(n: bigint, d: bigint): bigint {
  const magnitude = ((n < 0n ? -n : n) * 2n + d) / (2n * d);
  return n < 0n ? -magnitude : magnitude;
}
