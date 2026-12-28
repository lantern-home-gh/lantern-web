// documented.ts: exports documented to the standard; lint must report nothing.

/**
 * Adds two numbers.
 *
 * @param a - First addend.
 * @param b - Second addend.
 * @returns The sum.
 */
export function add(a: number, b: number): number {
  return helper(a) + b;
}

/**
 * Parses a positive integer.
 *
 * @param text - Decimal digits.
 * @returns The parsed number.
 * @throws {RangeError} When the text is not a positive integer.
 */
export const parsePositive = (text: string): number => {
  const value = Number(text);
  if (!Number.isInteger(value) || value <= 0) throw new RangeError(`Not a positive integer: ${text}`);
  return value;
};

/** Counts up from zero. */
export class Counter {
  count = 0;
}

// Not exported, so it needs no doc comment.
function helper(value: number): number {
  return value;
}
