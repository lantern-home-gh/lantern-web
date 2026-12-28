// list-column.tsx: one list on the Lists board (SPEC Section 8.7): a header in the list's colour with its icon,
// name, unchecked count, and menu, over the quick-add row and the items.
"use client";

import type { MemberColor } from "@app/shared";
import { useRef, type ReactNode } from "react";
import { useFocusHandoff } from "@/lib/use-focus-handoff";
import { cn, pendingOutline } from "@/lib/utils";

export interface ListColumnProps {
  /** The element id; the screen scrolls to it. The name's id and the heading's (`<id>-heading`) are derived from it. */
  readonly id: string;
  readonly name: string;
  /** The list's emoji. */
  readonly icon: string;
  readonly color: MemberColor;
  /** The unchecked items, shown in the header. */
  readonly count: number;
  /** The count in words for screen readers, such as "5 to do". */
  readonly countLabel: string;
  /** Made or changed offline and still waiting for the server (DSP-8). */
  readonly pending?: boolean;
  /** The list's menu button, at the header's end. */
  readonly menu?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * A list's column: a `section` named by the list's name, its header in the list's fill and ink, the menu beside the
 * heading rather than in it, so the heading reads as the list alone.
 *
 * It keeps the keyboard's focus as its items' rows leave or move, each marked with `focusRowProps` by the screen
 * (`useFocusHandoff`, WCAG 2.4.3): an item checked follows itself under Checked while that's open, or else hands the
 * focus to the next item; with no item left, the heading takes it.
 */
export function ListColumn({
  id,
  name,
  icon,
  color,
  count,
  countLabel,
  pending = false,
  menu,
  children,
  className,
}: ListColumnProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const handoffRef = useFocusHandoff(() => headingRef.current);
  return (
    <section
      ref={handoffRef}
      id={id}
      aria-labelledby={`${id}-name`}
      data-pending={pending ? "" : undefined}
      className={cn(
        "flex flex-col overflow-hidden rounded-card border border-border bg-surface",
        pendingOutline(pending),
        className,
      )}
    >
      <div
        className="flex items-center gap-1 py-1.5 pr-1.5 pl-3.5"
        style={{
          backgroundColor: `var(--member-${color}-fill)`,
          color: `var(--member-${color}-ink)`,
        }}
      >
        {/* Takes the focus from script alone (`tabIndex={-1}`): when no item is left, or after Clear. */}
        <h2
          ref={headingRef}
          id={`${id}-heading`}
          tabIndex={-1}
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-sm text-base font-extrabold outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span aria-hidden>{icon}</span>
          <span id={`${id}-name`} className="min-w-0 flex-1 truncate">
            {name}
          </span>
          <span aria-hidden className="pr-2 text-sm font-bold tabular-nums">
            {count}
          </span>
          <span className="sr-only">{countLabel}</span>
        </h2>
        {menu}
      </div>
      {children}
    </section>
  );
}
