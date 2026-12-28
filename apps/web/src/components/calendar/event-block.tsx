// event-block.tsx: one event on a calendar grid (SPEC Section 8.4): member fill and ink on a rounded card, the title in
// bold, the time below, a dot per member when there are several, and a dashed outline while a change awaits the server.
"use client";

import type { MemberColor } from "@app/shared";
import type { ComponentProps } from "react";
import { cn, pendingOutline } from "@/lib/utils";

export interface EventBlockProps extends Omit<ComponentProps<"button">, "color"> {
  readonly title: string;
  /** The time line under the title; none for an all-day event. */
  readonly time?: string;
  /** The event's colour: the first member's, or the calendar's for events with no members. */
  readonly color: MemberColor;
  /** Every member's colour, for the dots; one or none shows no dots. */
  readonly memberColors?: readonly MemberColor[];
  /** Dense: a single line, for the all-day strip and short events. */
  readonly compact?: boolean;
  /** Made or changed offline and waiting for the server (DSP-8): drawn with a dashed outline. */
  readonly pending?: boolean;
}

/** An event block: a button, so it can open the event's detail (#51). */
export function EventBlock({
  title,
  time,
  color,
  memberColors = [],
  compact = false,
  pending = false,
  className,
  ...props
}: EventBlockProps) {
  const dots = memberColors.length > 1 ? memberColors : [];
  return (
    <button
      type="button"
      data-member-color={color}
      data-pending={pending ? "" : undefined}
      style={{
        backgroundColor: `var(--member-${color}-fill)`,
        color: `var(--member-${color}-ink)`,
      }}
      className={cn(
        "flex w-full flex-col items-start overflow-hidden rounded-event text-left text-caption leading-tight",
        "px-2.5 py-1",
        "focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-2",
        pendingOutline(pending),
        className,
      )}
      {...props}
    >
      <span className="flex w-full items-center gap-1">
        <span className="min-w-0 flex-1 truncate text-event">{title}</span>
        {dots.length > 0 && (
          <span className="flex shrink-0 gap-0.5" aria-hidden>
            {dots.map((dot, index) => (
              <span
                // The same colour can appear twice; the position keeps keys unique.
                key={`${dot}-${String(index)}`}
                className="size-2 rounded-pill"
                style={{ backgroundColor: `var(--member-${dot}-accent)` }}
              />
            ))}
          </span>
        )}
      </span>
      {time !== undefined && !compact && (
        <span className="truncate font-medium tabular-nums">{time}</span>
      )}
    </button>
  );
}
