// scrub.ts: an error's message as a report carries it: quoted text, email addresses, ids, and numbers taken out, and
// nothing past 200 characters.

// TEL-2 (#1871, SPEC Section 6.21). An error's message can hold whatever the code had in hand: a list's name in
// quotes, an amount, an email address, a record's id. The rules take out what has the shape of a value and keep the
// words around it, which come from the code, so "Cannot read 'Grandma's list'" becomes "Cannot read <text>". The
// result never changes when scrubbed again, which the report schema checks.

/** The longest message a report keeps. */
export const MAX_REPORT_MESSAGE = 200;

/**
 * Text between a pair of quotes of one kind: straight, backtick, or curly. An apostrophe inside a word neither opens
 * nor ends one, so "Can't" stays and 'Grandma's list' goes whole.
 */
const QUOTED = /"[^"]*"|`[^`]*`|“[^”]*”|‘.*?’(?!\p{L})|(?<![\p{L}\p{N}])'.*?'(?![\p{L}\p{N}])/gu;

/** An email address, or anything shaped like one. */
const EMAIL = /[^\s@<>()"'`]+@[^\s@<>()"'`]+\.[^\s@<>()"'`]+/gu;

/** A UUID, taken whole so its letters don't stay behind. */
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/giu;

/** A word holding a digit (an id, a hash, a token, `0x1f`), or a number with its separators. */
const NUMBERISH = /[\p{L}_]*\p{N}[\p{L}\p{N}_.,:/-]*/gu;

/**
 * An error's message with what may be household data taken out: quoted text as `<text>`, email addresses as
 * `<email>`, ids and numbers as `<n>`, runs of space as one, and at most {@link MAX_REPORT_MESSAGE} characters, the
 * last an ellipsis when cut.
 *
 * @param message - The error's message, as thrown.
 * @returns The scrubbed message; scrubbing it again gives the same.
 */
export function scrubMessage(message: string): string {
  const scrubbed = message
    .replace(QUOTED, "<text>")
    .replace(EMAIL, "<email>")
    .replace(UUID, "<n>")
    .replace(NUMBERISH, "<n>")
    .replace(/\s+/gu, " ")
    .trim();
  return scrubbed.length <= MAX_REPORT_MESSAGE
    ? scrubbed
    : `${scrubbed.slice(0, MAX_REPORT_MESSAGE - 1)}…`;
}
