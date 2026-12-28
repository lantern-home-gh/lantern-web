// moving-row.tsx: a list row's wrapper for its motion as it leaves or joins its list (#693): the outer box collapses or
// grows, and the inner one clips the row, whatever its own minimum height.

// Given a move key, it also slides to its new place when its list is reordered (#2045).

import type { ReactNode } from "react";
import { focusRowProps } from "@/lib/use-focus-handoff";
import { motionClass, type RowMotion } from "@/lib/use-leaving";
import { moveRowProps } from "@/lib/use-row-moves";

/**
 * The wrapper: a row staying put is plain; a leaving one takes `row-leave` and a joining one `row-enter` (globals.css).
 *
 * @param props - The motion, the row's key for the focus, and the row.
 * @param props.motion - How the row moves, from `useLeaving`.
 * @param props.focusKey - Given, the row's key for `useFocusHandoff`, so the focus is handed on when it leaves; a
 *   leaving row is marked as such, and isn't handed the focus.
 * @param props.moveKey - Given, the row's key for `useRowMoves`, so it slides to its new place when its list is
 *   reordered.
 * @param props.children - The row.
 */
export function MovingRow({
  motion,
  focusKey,
  moveKey,
  children,
}: {
  readonly motion: RowMotion;
  readonly focusKey?: string;
  readonly moveKey?: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={motionClass(motion)}
      {...(focusKey === undefined ? {} : focusRowProps(focusKey, motion === "leaving"))}
      {...(moveKey === undefined ? {} : moveRowProps(moveKey))}
    >
      <div>{children}</div>
    </div>
  );
}
