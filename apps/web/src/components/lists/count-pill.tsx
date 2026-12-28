// count-pill.tsx: a list's count of unchecked items, in the list's fill and ink, on its chip in Lists and beside its
// name in To-dos' list panel.

import type { MemberColor } from "@app/shared";

/**
 * The count, in a pill of the list's colour.
 *
 * @param props - The list's colour and the count.
 * @param props.color - The list's colour, whose fill and ink the pill takes.
 * @param props.count - The number shown.
 * @returns The pill.
 */
export function CountPill(props: { readonly color: MemberColor; readonly count: number }) {
  return (
    <span
      className="min-w-5 rounded-full px-1.5 text-center text-xs font-bold tabular-nums"
      style={{
        backgroundColor: `var(--member-${props.color}-fill)`,
        color: `var(--member-${props.color}-ink)`,
      }}
    >
      {props.count}
    </span>
  );
}
