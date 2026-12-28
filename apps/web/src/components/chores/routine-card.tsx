// routine-card.tsx: a routine at the top of its member's column (SPEC Section 8.5): its name, its steps done of all,
// and when its window ends, with Start, or Keep going, opening its steps one at a time.
"use client";

import type { MemberColor } from "@app/shared";
import { CheckIcon, SunriseIcon } from "lucide-react";
import { cn, pendingOutline } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export interface RoutineCardProps {
  readonly name: string;
  /** Its steps done and all, worded ("2 of 4 steps · until 8:30"). */
  readonly progress: string;
  /** Whether every step is done. */
  readonly complete: boolean;
  /** Whether its window is on now: Start is filled then, and outlined otherwise. */
  readonly now: boolean;
  /** The column's member's colour, for the edge and the button. */
  readonly color: MemberColor;
  /** The button's words: Start, Keep going, or See it. */
  readonly action: string;
  /** Whether a step write waits to be sent (DSP-8): a dashed outline. */
  readonly pending?: boolean;
  readonly disabled?: boolean;
  readonly onOpen: () => void;
}

/**
 * The card: a region named by the routine, its edge in the member's colour. All done, its icon fades and its name is
 * muted: faded text would fall below contrast.
 */
export function RoutineCard({
  name,
  progress,
  complete,
  now,
  color,
  action,
  pending = false,
  disabled = false,
  onOpen,
}: RoutineCardProps) {
  return (
    <section
      aria-label={name}
      data-pending={pending ? "" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-card border border-l-[6px] border-border bg-surface py-2 pr-2 pl-3",
        pendingOutline(pending),
      )}
      style={{ borderLeftColor: `var(--member-${color}-accent)` }}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-muted",
          complete && "opacity-60",
        )}
      >
        {complete ? <CheckIcon className="size-5" /> : <SunriseIcon className="size-5" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn("truncate text-body font-bold", complete && "text-text-muted")}>
          {name}
        </span>
        <span className="text-caption font-semibold text-text-muted">{progress}</span>
      </span>
      <Button
        size="sm"
        variant={now && !complete ? "default" : "outline"}
        disabled={disabled}
        onClick={onOpen}
        className="shrink-0"
      >
        {action}
      </Button>
    </section>
  );
}
