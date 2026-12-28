// focus-handoff.ts: where the keyboard's focus goes once the row holding it leaves a list, decided on plain data; the
// page's half, which watches the rows and moves the focus, is use-focus-handoff.ts.

/** A row on screen now, as the hand-off sees it. */
export interface HandoffRow {
  /** The row's key: the same for a row that moved (a chore into Done), different for one that left. */
  readonly key: string;
  /** One entry per control in the row, in order: whether it can take the focus now (not disabled). */
  readonly enabled: readonly boolean[];
}

/**
 * The place of a row's last control, whatever it has: for focus that goes back to a row from a dialog opened from its
 * last control, as an item's editor is opened from the item's menu.
 */
export const LAST_CONTROL = Number.POSITIVE_INFINITY;

/** Where the focus goes: a row, by its place among the rows now, and a control, by its place in that row. */
export interface HandoffTarget {
  readonly row: number;
  readonly control: number;
  /**
   * Whether the control can take the focus now. False when every row on offer has only disabled controls, as while a
   * queue disables its buttons to send a decision: the focus then waits for this control to be enabled.
   */
  readonly ready: boolean;
}

/**
 * Where the focus goes once the row holding it has left (WCAG 2.4.3: a removed control drops the focus to the page,
 * where the next Tab starts again from the top).
 *
 * - **Which row:** the row itself when its key is still on screen, since it moved, as a chore checked off moves under
 *   Done, so the person can undo it at once; else the rows that followed it, nearest first, so a run of answers goes
 *   down the list; else the rows before it, nearest first. Rows that weren't there before, such as a request moved to
 *   another section under a key of its own, aren't offered.
 * - **Which control:** the one at the place of the control that had the focus (a chore's check, a request's Approve),
 *   or the row's last when it has fewer; when that one is disabled, the row's first enabled control.
 * - A row without an enabled control is passed over. If every row on offer is, the first with any control is chosen
 *   to wait (`ready: false`) rather than none, since a queue's buttons are disabled only while its decision is sent.
 *
 * @param before - The keys of the rows as they were while the focus was in the list, in order, leaving rows included.
 * @param rows - The rows on screen now, in order, leaving rows left out.
 * @param lost - The key of the row that held the focus.
 * @param control - The place, in its row, of the control that held the focus, or {@link LAST_CONTROL} for the row's
 *   last.
 * @returns The row and control to focus, or null when no row is left, for the caller's fallback (the list's heading).
 */
export function handoffTarget(
  before: readonly string[],
  rows: readonly HandoffRow[],
  lost: string,
  control: number,
): HandoffTarget | null {
  const at = before.indexOf(lost);
  const order = at < 0 ? [lost] : [lost, ...before.slice(at + 1), ...before.slice(0, at).reverse()];
  const offered = new Set<string>();
  let waiting: HandoffTarget | null = null;
  for (const key of order) {
    if (offered.has(key)) continue;
    offered.add(key);
    for (const [row, shown] of rows.entries()) {
      if (shown.key !== key || shown.enabled.length === 0) continue;
      const same = Math.min(Math.max(control, 0), shown.enabled.length - 1);
      if (shown.enabled[same] === true) return { row, control: same, ready: true };
      const first = shown.enabled.indexOf(true);
      if (first >= 0) return { row, control: first, ready: true };
      waiting ??= { row, control: same, ready: false };
    }
  }
  return waiting;
}
