// draft-error.ts: the field an editor marks wrong as its draft changes, so a mark set by Save goes once the field is
// put right, rather than staying with `aria-invalid` until the next Save.

/**
 * The error a form shows after a change. None is shown until Save finds one, so a field isn't marked wrong while it's
 * first filled in; once one is shown, the check runs again on each change, so the mark leaves the field as it's fixed
 * and moves to the next wrong one, if any.
 *
 * @param shown - The error shown before the change, or null.
 * @param draft - The draft after the change.
 * @param check - The check Save runs, giving the first wrong field or null.
 * @returns The error to show now, or null.
 */
export function recheckedError<Draft, Wrong>(
  shown: Wrong | null,
  draft: Draft,
  check: (draft: Draft) => Wrong | null,
): Wrong | null {
  return shown === null ? null : check(draft);
}
