// range.ts: one byte range of a file, as a request asks for it before the file's size is known, and the bytes it covers
// once it is.

/**
 * One byte range as a request asks for it: from `start` to `end`, both included (null for the file's end), or the
 * `last` bytes.
 */
export type AskedRange =
  { readonly start: number; readonly end: number | null } | { readonly last: number };

/** A part of a file: its first and last bytes' offsets, both included. */
export interface Part {
  readonly start: number;
  readonly end: number;
}

/**
 * The bytes a range covers in a file of a known size, as RFC 9110 (Section 14.1.2) reads it: an end past the file's is
 * cut to it, and more last bytes than it has are all of it.
 *
 * @param asked - The range asked for.
 * @param size - The file's size in bytes.
 * @returns Its first and last bytes' offsets, both included; `unsatisfiable` for a range wholly past the end (a 416).
 */
export function rangeWithin(asked: AskedRange, size: number): Part | "unsatisfiable" {
  if ("last" in asked) {
    if (asked.last === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - asked.last), end: size - 1 };
  }
  if (asked.start >= size) return "unsatisfiable";
  return { start: asked.start, end: Math.min(asked.end ?? size - 1, size - 1) };
}
