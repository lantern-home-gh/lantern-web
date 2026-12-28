// column-tab.ts: which column a phone's Chores screen shows, one at a time under its tabs: read from `?member=`, where
// the plain address starts on the signed-in member's own.

/** The address parameter that holds the tab chosen. */
export const COLUMN_PARAM = "member";

/**
 * The column a phone shows: the address's choice while it names a column shown, else the signed-in member's, else the
 * first. A choice no longer shown, such as Anyone's on a day without anyone's chores or a stale link's member, reads as
 * no choice, so the screen never shows an empty tab.
 *
 * @param param - The address's `?member=`, or null without one.
 * @param selfId - The signed-in member, whose own column the screen starts on; none without a member.
 * @param keys - The columns shown, in order: the members' ids, then Anyone's key.
 * @returns The key of the column to show, or undefined while none is shown.
 */
export function shownColumn(
  param: string | null,
  selfId: string | null | undefined,
  keys: readonly string[],
): string | undefined {
  if (param !== null && keys.includes(param)) return param;
  if (selfId != null && keys.includes(selfId)) return selfId;
  return keys[0];
}
