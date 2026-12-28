// habit-card.tsx: a habit in its member's column: its emoji, title, the shown day's period's count against its
// target, and its streak, with a button to log one more on that day and another to take one off.
"use client";

import type { MemberColor } from "@app/shared";
import { MinusIcon, PlusIcon } from "lucide-react";
import { IconButton } from "@/components/icon-button";
import { cn, pendingOutline } from "@/lib/utils";

export interface HabitCardProps {
  readonly title: string;
  readonly emoji: string | null;
  /** The shown day's period's count against the target, worded ("3 of 5 this week", "3 of 5 that week"). */
  readonly progress: string;
  /** The streak, worded ("4 weeks in a row"); none while there's no streak. */
  readonly streak: string | null;
  /** Whether the shown day's period met its target. */
  readonly met: boolean;
  /** The column's member's colour, for the edge and the count. */
  readonly color: MemberColor;
  /** Whether the day has a count to take one off; without one, − stays but can't be pressed. */
  readonly canTakeOne: boolean;
  /** Whether a log waits to be sent (DSP-8): a dashed outline. */
  readonly pending?: boolean;
  /** Whether the buttons wait, as for a column the viewer can't check off. */
  readonly disabled?: boolean;
  /** Words for the buttons, for screen readers: "Log Read 20 minutes", "Take one off Read 20 minutes". */
  readonly addLabel: string;
  readonly takeLabel: string;
  /** Opens the habit in its editor, making its title a button; none leaves the title as text. */
  readonly onOpen?: () => void;
  readonly onAdd: () => void;
  readonly onTake: () => void;
}

/**
 * The card: a region named by the habit, its edge in the member's colour, as a routine's card. Met in that period, its
 * count shows in the member's accent. − stays at zero, unavailable but focusable, so taking the last one off keeps the
 * focus on it, where a button that left would drop it on the page.
 *
 * @param props - The habit's words, its state, and the two presses.
 * @param props.title - The habit's title.
 * @param props.emoji - Its emoji, if any.
 * @param props.progress - The shown day's period's count, worded.
 * @param props.streak - The streak, worded, or none.
 * @param props.met - Whether the shown day's period met its target.
 * @param props.color - The member's colour.
 * @param props.canTakeOne - Whether the day has a count to take off.
 * @param props.pending - Whether a log waits to be sent.
 * @param props.disabled - Whether the buttons wait.
 * @param props.addLabel - The add button's name.
 * @param props.takeLabel - The take-off button's name.
 * @param props.onAdd - Logs one more on the day shown.
 * @param props.onTake - Takes one off the day shown.
 * @param props.onOpen - Opens the habit's editor.
 */
export function HabitCard({
  title,
  emoji,
  progress,
  streak,
  met,
  color,
  canTakeOne,
  pending = false,
  disabled = false,
  addLabel,
  takeLabel,
  onAdd,
  onTake,
  onOpen,
}: HabitCardProps) {
  return (
    <section
      aria-label={title}
      data-pending={pending ? "" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-card border border-l-[6px] border-border bg-surface py-2 pr-2 pl-3",
        pendingOutline(pending),
      )}
      style={{ borderLeftColor: `var(--member-${color}-accent)` }}
    >
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-muted text-xl"
      >
        {emoji ?? "⭐"}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {onOpen === undefined ? (
          <span className="truncate text-body font-bold">{title}</span>
        ) : (
          <button
            type="button"
            onClick={onOpen}
            className="truncate rounded-sm text-left text-body font-bold hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {title}
          </button>
        )}
        <span className="flex flex-wrap items-center gap-x-2 text-caption font-semibold text-text-muted">
          <span style={met ? { color: `var(--member-${color}-ink)` } : undefined}>{progress}</span>
          {streak !== null && <span>🔥 {streak}</span>}
        </span>
      </span>
      <IconButton
        size="sm"
        variant="ghost"
        label={takeLabel}
        focusableWhenDisabled={!disabled}
        disabled={disabled || !canTakeOne}
        onClick={onTake}
      >
        <MinusIcon />
      </IconButton>
      <IconButton size="sm" variant="outline" label={addLabel} disabled={disabled} onClick={onAdd}>
        <PlusIcon />
      </IconButton>
    </section>
  );
}
