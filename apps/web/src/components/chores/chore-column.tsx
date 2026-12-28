// chore-column.tsx: a member's column on the Chores screen (SPEC Section 8.5): a header in their fill with their avatar,
// name, star balance, progress ring, and savings goal, their open chores, then a Done group.

import type { MemberColor } from "@app/shared";
import type { CSSProperties, ReactNode, Ref } from "react";
import { moveRowProps } from "@/lib/use-row-moves";
import { cn } from "@/lib/utils";
import { ProgressRing } from "./progress-ring";

export interface ChoreColumnProps {
  /** Names the column: the member's name, or "Anyone". */
  readonly name: string;
  /** The member's colour for the header; none for anyone's, which is muted. */
  readonly color: MemberColor | null;
  /** Their avatar, or anyone's glyph. */
  readonly avatar: ReactNode;
  /** The star balance, worded ("★ 24"); none while points are off, or for anyone's. */
  readonly stars?: string | null;
  /** The member's savings goal and how close they are (RWD-5), under the header's row; none without one. */
  readonly goal?: ReactNode;
  readonly done: number;
  readonly total: number;
  /** The progress in words: "3 of 5 done". */
  readonly progressLabel: string;
  /** The Done group's heading. */
  readonly doneHeading: string;
  /** The open chores' cards, routines first. */
  readonly children?: ReactNode;
  /** The done chores' cards; none leaves the group out. */
  readonly doneCards?: ReactNode;
  /** The line shown under the header while the column has nothing on the day ("Nothing today"); none otherwise. */
  readonly empty?: string | null;
  /** Drawn over the whole column, such as a celebration. */
  readonly overlay?: ReactNode;
  readonly className?: string;
  /** The column's element, which holds every chore, for their slides between the open and done ones (`useRowMoves`). */
  readonly ref?: Ref<HTMLElement>;
}

/** The column: a region named by its member, at least 260 px wide (SPEC Section 8.5). */
export function ChoreColumn({
  name,
  color,
  avatar,
  stars,
  goal,
  done,
  total,
  progressLabel,
  doneHeading,
  children,
  doneCards,
  empty,
  overlay,
  className,
  ref,
}: ChoreColumnProps) {
  return (
    // --row-gap is the gap a chore leaving the column closes as it collapses (#693).
    <section
      ref={ref}
      aria-label={name}
      className={cn("relative flex min-w-65 flex-col gap-2.5 [--row-gap:0.625rem]", className)}
    >
      <div
        className={cn(
          "flex flex-col gap-2 rounded-card px-4 py-3",
          color === null ? "bg-surface-muted text-text" : "bg-(--column-fill) text-(--column-ink)",
        )}
        style={
          color === null
            ? undefined
            : ({
                "--column-fill": `var(--member-${color}-fill)`,
                "--column-ink": `var(--member-${color}-ink)`,
              } as CSSProperties)
        }
      >
        <div className="flex items-center gap-3">
          {avatar}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-title">{name}</span>
            {stars != null && <span className="text-caption font-bold">{stars}</span>}
          </span>
          <ProgressRing done={done} total={total} label={progressLabel} />
        </div>
        {goal}
      </div>
      {empty != null && <p className="px-1 text-body text-text-muted">{empty}</p>}
      {children}
      {doneCards != null && (
        <>
          {/* It slides with the chores as one comes into Done or leaves it, rather than jumping a row. */}
          <h3
            className="mt-1.5 px-1 text-caption font-extrabold tracking-wide text-text-muted uppercase"
            {...moveRowProps("done-heading")}
          >
            {doneHeading}
          </h3>
          {doneCards}
        </>
      )}
      {overlay}
    </section>
  );
}
