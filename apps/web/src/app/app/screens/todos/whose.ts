// whose.ts: whose to-dos the To-dos page shows, Everyone's or one member's: read from and written to `?member=`, where
// the plain address is the page's starting choice, and the to-dos that choice keeps.

import { itemAssignees, type ListItem } from "@app/shared";

/** The address parameter that holds the choice. */
export const WHOSE_PARAM = "member";
/** Its value for Everyone, where the page starts on someone's own. */
export const EVERYONE = "everyone";

/**
 * Whose to-dos the page shows: the address's choice, else where the page starts. An id that is no member's reads as
 * Everyone, so a stale link shows everything rather than nothing.
 *
 * @param param - The address's `?member=`, or null without one.
 * @param start - Where the page starts: the signed-in member's id on a phone (LST-8), else null for Everyone.
 * @param memberIds - The household's active members, or undefined while they load (the address is trusted meanwhile).
 * @returns A member's id, or null for Everyone.
 */
export function whoseFrom(
  param: string | null,
  start: string | null,
  memberIds: ReadonlySet<string> | undefined,
): string | null {
  if (param === EVERYONE) return null;
  const chosen = param ?? start;
  if (chosen === null || (memberIds !== undefined && !memberIds.has(chosen))) return null;
  return chosen;
}

/**
 * The address's `?member=` for a choice: the member's id, or for Everyone none where the page starts on Everyone and
 * {@link EVERYONE} where it starts on someone's own. Choosing one's own chip on a phone still writes the id, so the
 * plain address only ever means the choice not yet made, and a link shared to a desktop keeps it.
 *
 * @param whose - A member's id, or null for Everyone.
 * @param start - Where the page starts, as for {@link whoseFrom}.
 * @returns The parameter's value, or null to leave it out.
 */
export function whoseParam(whose: string | null, start: string | null): string | null {
  if (whose !== null) return whose;
  return start === null ? null : EVERYONE;
}

/**
 * The to-dos a choice keeps: all of them for Everyone, else the ones the member is among the people of, so a to-do for
 * several people is under each of them (LST-8). Unassigned to-dos are nobody's, so they show only under Everyone.
 *
 * @param todos - The to-dos, from any number of lists.
 * @param whose - A member's id, or null for Everyone.
 * @returns The kept to-dos, in their order.
 */
export function todosOf<Todo extends Pick<ListItem, "assigneeIds">>(
  todos: readonly Todo[],
  whose: string | null,
): Todo[] {
  return whose === null ? [...todos] : todos.filter((todo) => itemAssignees(todo).includes(whose));
}
