// choices.ts: the choices To-dos' list panel and chips offer: All to-dos with every list's open count, then each to-do
// list with its own.

import type { MemberColor } from "@app/shared";
import type { ListView } from "@/lib/offline-lists";

/** One to-do list as the panel and chips offer it. */
export interface ListChoice {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly color: MemberColor;
  /** Its unchecked to-dos, waiting writes included. */
  readonly count: number;
}

/**
 * The to-do lists as choices, in board order, and their open to-dos in all.
 *
 * @param lists - The household's to-do lists, from the board with its waiting writes folded in (offline-lists.ts),
 *   whose unchecked counts follow them.
 * @returns Each list's choice and the total for All to-dos.
 */
export function listChoices(lists: readonly ListView[]): {
  readonly total: number;
  readonly lists: readonly ListChoice[];
} {
  const choices = lists.map((list) => ({
    id: list.id,
    name: list.name,
    icon: list.icon,
    color: list.color,
    count: list.uncheckedCount,
  }));
  return { total: choices.reduce((sum, choice) => sum + choice.count, 0), lists: choices };
}
