// memo.ts: what saving a transaction's memo in place sends, pure: trimmed, empty clearing it, and nothing at all when
// it didn't change.

// #1833. The field and the wire are `note`; the screens call it the memo.

/** The longest memo a transaction keeps (`entryFields.note` in @app/shared). */
export const MEMO_MAX = 1000;

/**
 * The change a memo typed in place makes: the text trimmed, an empty one clearing the memo, or none when it's the memo
 * the transaction already has.
 *
 * @param current - The transaction's memo now, null for none.
 * @param typed - What was typed.
 * @returns The update's body, or null when there's nothing to send.
 */
export function memoChange(
  current: string | null,
  typed: string,
): { readonly note: string | null } | null {
  const trimmed = typed.trim().slice(0, MEMO_MAX);
  const note = trimmed === "" ? null : trimmed;
  return note === (current ?? null) ? null : { note };
}
