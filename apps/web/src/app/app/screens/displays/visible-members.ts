// visible-members.ts: a display's chosen members as its form edits them and saves them back.

/**
 * The members the form starts with: the stored choice less anyone no longer active, or everyone active for none.
 *
 * @param stored - The display's `visibleMemberIds`: null for everyone.
 * @param active - The ids of the active members the picker shows.
 * @returns The ids to start the picker with.
 */
export function seedVisible(stored: readonly string[] | null, active: readonly string[]): string[] {
  if (stored === null) return [...active];
  const shown = new Set(active);
  return stored.filter((id) => shown.has(id));
}

/**
 * The choice to save: null (everyone, members added later too) when every active member is chosen, compared as sets,
 * since a deactivated member's leftover id once made a partial choice count as everyone (#1337); otherwise the chosen
 * active members.
 *
 * @param visible - The ids the picker has chosen.
 * @param active - The ids of the active members.
 * @returns The `visibleMemberIds` to save.
 */
export function visibleToSave(
  visible: readonly string[],
  active: readonly string[],
): string[] | null {
  const chosen = new Set(visible);
  const kept = active.filter((id) => chosen.has(id));
  return kept.length === active.length ? null : kept;
}
