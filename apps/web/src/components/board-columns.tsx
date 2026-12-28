// board-columns.tsx: columns side by side that scroll sideways when they outgrow the screen (SPEC Section 8.7): the
// Lists board, and the chores board after it.
"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface BoardColumnsProps {
  /** The columns, one element each. */
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * A row of columns, each at least 17rem wide and growing to share the room up to 28rem, top-aligned so a short column
 * doesn't stretch; the row scrolls sideways past the screen's edge.
 */
export function BoardColumns({ children, className }: BoardColumnsProps) {
  return (
    <div
      className={cn(
        "flex items-start gap-4 overflow-x-auto pb-2 *:max-w-md *:shrink-0 *:grow *:basis-68",
        className,
      )}
    >
      {children}
    </div>
  );
}
