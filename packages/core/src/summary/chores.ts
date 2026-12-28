// chores.ts: a member's chores today as the widgets' summary gives them, counted as Home's chores card counts them:
// their own, then anyone's they did.

import { SUMMARY_LIMITS, placeAnyoneDone, type ChoreDay, type Summary } from "@app/shared";

/**
 * A member's chores on a day: how many, how many settled, and the next few unsettled. Anyone's chores the member did,
 * or that wait for an adult's approval, count among theirs (`placeAnyoneDone`, decision 1188), so a widget's numbers
 * match Home's card and the Chores screen's ring; anyone's still open stay out, as no one's in particular.
 *
 * @param day - The day's chores, as `choreDay` read them.
 * @param memberId - The member, or null for a login without one.
 * @returns Their due and done counts and the next unsettled ones; none for a member without a column.
 */
export function memberChores(
  day: Pick<ChoreDay, "columns" | "anyone">,
  memberId: string | null,
): Summary["chores"] {
  const { columns } = placeAnyoneDone(day.columns, day.anyone);
  const mine = columns.find((column) => column.memberId === memberId)?.occurrences ?? [];
  return {
    due: mine.length,
    done: mine.filter((occurrence) => occurrence.completion !== null).length,
    next: mine
      .filter((occurrence) => occurrence.completion === null)
      .slice(0, SUMMARY_LIMITS.chores)
      .map(({ title, emoji, time }) => ({ title, emoji, time })),
  };
}
