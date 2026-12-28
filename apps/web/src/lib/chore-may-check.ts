// chore-may-check.ts: whether a column's chores, routines, and habits can be checked off here on the day shown: who
// is looking, whose column it is, and whether the day has come.

import { Temporal, type MemberRole } from "@app/shared";
import type { Surface } from "./navigation";

/**
 * Whether a column's chores can be checked off (MEM-1, CHR-3). A display checks anyone's (the no-PIN set); in the app
 * an adult or admin checks every column, a child their own and anyone's, and the contributor none. Whoever looks, a day
 * after the household's today can't be checked: the server refuses it (422 `not_yet`), so a check there would show
 * done for a moment and then flip back with a toast (#1391). Today and earlier days can.
 *
 * @param options - The column, the day, and who is looking.
 * @param options.surface - The app or a display.
 * @param options.role - In the app, the signed-in member's role; none on a display.
 * @param options.selfId - In the app, the signed-in member.
 * @param options.columnId - The column: a member's id, or null for anyone's.
 * @param options.day - The day shown.
 * @param options.today - The household's today, on its own clock.
 * @returns Whether its checks are enabled.
 */
export function mayCheckChores({
  surface,
  role,
  selfId,
  columnId,
  day,
  today,
}: {
  readonly surface: Surface;
  readonly role?: MemberRole | null;
  readonly selfId?: string | null;
  readonly columnId: string | null;
  readonly day: Temporal.PlainDate;
  readonly today: Temporal.PlainDate;
}): boolean {
  if (Temporal.PlainDate.compare(day, today) > 0) return false;
  return (
    surface === "display" ||
    role === "admin" ||
    role === "adult" ||
    (role === "child" && (columnId === null || columnId === selfId))
  );
}
