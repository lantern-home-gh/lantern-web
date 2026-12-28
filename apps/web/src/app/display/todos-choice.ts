// todos-choice.ts: which to-dos a display's Today panel and Home show: the overdue ones, then those due today, for the
// members on screen, with unassigned ones always shown; headed as the To-dos page heads them.

import { itemAssignees, type Temporal } from "@app/shared";
import type { ListItemView, ListView } from "@/lib/offline-lists";
import { dueSections, type DueSection } from "../app/screens/todos/sections";

/** A to-do with the list it is on. */
export type PanelTodo = ListItemView & { readonly list: ListView };

/**
 * The panel's to-dos: every to-do list's unchecked to-dos that are overdue or due today on the household's wall
 * clock, through the To-dos page's own headings (`dueSections`), so the two never disagree about what is overdue.
 * A to-do shows while any of its people is on screen; one for no one is everyone's, so it always shows, as a meal
 * for no one does.
 *
 * @param lists - The board, waiting writes folded in; only its to-do lists count.
 * @param now - Now on the household's wall clock.
 * @param shown - The members on screen (`shownMembers` in meals-choice.ts); null for everyone.
 * @returns Overdue, then Today, each only when it has a to-do, in due order.
 */
export function todaysTodos(
  lists: readonly ListView[],
  now: Temporal.PlainDateTime,
  shown: readonly string[] | null,
): DueSection<PanelTodo>[] {
  return dueSections(openTodos(lists, shown), now).filter(
    (section) => section.kind === "overdue" || section.kind === "today",
  );
}

/**
 * Home's to-dos card (DASH-1): what the Today panel shows or, when nothing is overdue or due today, the to-dos with no
 * due date, which never come due and so would otherwise never reach Home (#616). Dated to-dos due later stay off.
 *
 * @param lists - The board, waiting writes folded in; only its to-do lists count.
 * @param now - Now on the household's wall clock.
 * @param shown - The members on screen; null for everyone.
 * @returns The sections to list, and whether they are the undated ones.
 */
export function homeTodos(
  lists: readonly ListView[],
  now: Temporal.PlainDateTime,
  shown: readonly string[] | null,
): { readonly undated: boolean; readonly sections: DueSection<PanelTodo>[] } {
  const due = todaysTodos(lists, now, shown);
  if (due.length > 0) return { undated: false, sections: due };
  return {
    undated: true,
    sections: dueSections(openTodos(lists, shown), now).filter(
      (section) => section.kind === "none",
    ),
  };
}

/**
 * Every to-do list's unchecked to-dos for the members on screen, under the To-dos page's due headings (Overdue, Today,
 * Tomorrow, the five days after, Later, No date), as a large to-dos card on Home lists them (#1816).
 *
 * @param lists - The board, waiting writes folded in; only its to-do lists count.
 * @param now - Now on the household's wall clock.
 * @param shown - The members on screen; null for everyone.
 * @returns The headings, in order, with nothing empty.
 */
export function allTodos(
  lists: readonly ListView[],
  now: Temporal.PlainDateTime,
  shown: readonly string[] | null,
): DueSection<PanelTodo>[] {
  return dueSections(openTodos(lists, shown), now);
}

/**
 * Every to-do list's unchecked to-dos for the members on screen, with the list each is on. A to-do shows while any of
 * its people is on screen (LST-8); one for no one is everyone's, so it always shows, as a meal for no one does.
 *
 * @param lists - The board.
 * @param shown - The members on screen; null for everyone.
 * @returns The to-dos.
 */
function openTodos(lists: readonly ListView[], shown: readonly string[] | null): PanelTodo[] {
  const forScreen = (item: ListItemView) => {
    const people = itemAssignees(item);
    return shown === null || people.length === 0 || people.some((id) => shown.includes(id));
  };
  return lists
    .filter((list) => list.type === "todo")
    .flatMap((list) =>
      list.items
        .filter((item) => !item.checked && forScreen(item))
        .map((item) => ({ ...item, list })),
    );
}
