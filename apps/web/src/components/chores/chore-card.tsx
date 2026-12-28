// chore-card.tsx: one of a day's chores as a column shows it (SPEC Section 8.5): its emoji, title, time, and points, and
// a large round check in the member's colour; done or skipped, faded and struck through, saying who and when.
"use client";

import { MEMBER_PALETTE_LIGHT, avatarInitialColor, type MemberColor } from "@app/shared";
import { CheckIcon, HourglassIcon, SkipForwardIcon } from "lucide-react";
import { useId, useState } from "react";
import { CheckBurst } from "@/components/check-burst";
import { useHold } from "@/lib/hold";
import { cn, pendingOutline } from "@/lib/utils";
import { captionIds, checkDescribedBy } from "./chore-caption";

export interface ChoreCardProps {
  readonly title: string;
  readonly emoji: string | null;
  /** Its due time, worded ("7:30 AM"); none for a chore without one. */
  readonly time?: string | null;
  /** The points it earns; none, or 0, shows no chip, as while points are off. */
  readonly stars?: number | null;
  /** For a time owed from an earlier day: the chip's words ("Overdue · Tue"). */
  readonly overdue?: string | null;
  /** Open, done, done and waiting for an adult's approval, or skipped by an adult (#2033). */
  readonly state: "open" | "done" | "pending" | "skipped";
  /** Who did it and when, once done ("Sam, 7:42"), or "Skipped". */
  readonly doneBy?: string | null;
  /** The column's member's colour, for the check; none for anyone's, which is muted. */
  readonly color: MemberColor | null;
  /** Whether a write to it waits to be sent (DSP-8): a dashed outline. */
  readonly pending?: boolean;
  readonly disabled?: boolean;
  /** Called with the new state when the check is pressed: done, or undone. */
  readonly onToggle?: (done: boolean) => void;
  /**
   * Called when the check is held for half a second instead, to choose who did it (#789) or skip it (#2033); none, a
   * press only clicks.
   */
  readonly onHold?: () => void;
  /** Called when the title is pressed, to open the chore in its editor; none leaves the title as text. */
  readonly onOpen?: () => void;
  /** Names the title's button: "Edit Bins out". */
  readonly openLabel?: string;
  /** A row inside a card, as Home's chores card lists them: no box of its own, and a smaller emoji. */
  readonly compact?: boolean;
}

/**
 * The card. The check is a `role="checkbox"` named by the title and described by its due time and overdue chip, or once
 * done by who did it, so a chore due several times a day has checks a screen reader tells apart (#1350). It is a 40 px
 * circle the display scales up, checked once done, waiting for approval, or skipped; a chore waiting shows an hourglass
 * in place of the tick, and a skipped one a skip mark in its colour on no fill, so it never reads as done. Done or
 * skipped, its emoji fades and its title is muted and struck through. Pressed to done, the check pops and
 * bursts stars in its colour (#693). With `onOpen`, the title is a button that opens the chore. With `onHold`, holding
 * the check for half a second runs it instead, while a ring fills around the check, as a to-do's does (#702); a chore
 * done through it bursts once it shows done. Compact (Home's card), it is a plain row with a 32 px emoji and a 28 px
 * check in a 40 px box, as wide as the card's progress rings, so they line up (#715).
 */
export function ChoreCard({
  title,
  emoji,
  time,
  stars,
  overdue,
  state,
  doneBy,
  color,
  pending = false,
  disabled = false,
  onToggle,
  onHold,
  onOpen,
  openLabel,
  compact = false,
}: ChoreCardProps) {
  const done = state !== "open";
  const captionId = useId();
  const ids = captionIds(captionId);
  // Each press that does the chore pops the check and bursts stars from it (#693); the count keys both, to replay,
  // each with a prefix of its own: siblings sharing a key kept every earlier burst, a ring of stars a press (#1407).
  const [bursts, setBursts] = useState(0);
  // A hold only asks who did it, so its burst waits until the chore shows done (as a to-do's row waits); a skip
  // bursts nothing, since nothing was done.
  const [armed, setArmed] = useState(false);
  const [seenDone, setSeenDone] = useState(done);
  if (done !== seenDone) {
    setSeenDone(done);
    if (done && armed) {
      setArmed(false);
      if (state !== "skipped") setBursts(bursts + 1);
    }
  }
  const press = useHold(
    onHold === undefined
      ? undefined
      : () => {
          if (!done) setArmed(true);
          onHold();
        },
    () => {
      setArmed(false);
      if (!done) setBursts(bursts + 1);
      onToggle?.(!done);
    },
  );
  // Anyone's chore has no member colour: its check takes the muted text colour, with the surface for the tick.
  const accent = color === null ? "var(--text-muted)" : `var(--member-${color}-accent)`;
  const glyph = color === null ? "var(--surface)" : avatarInitialColor(MEMBER_PALETTE_LIGHT[color]);
  return (
    <div
      data-pending={pending ? "" : undefined}
      className={cn(
        compact
          ? "flex min-h-11 items-center gap-3 rounded-lg"
          : "flex min-h-16 items-center gap-3 rounded-card border border-border bg-surface py-2 pr-2 pl-3",
        pendingOutline(pending),
      )}
    >
      {/* Done fades the emoji only: faded text would fall below contrast, so the title is muted with its token. */}
      <span
        aria-hidden
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full bg-surface-muted",
          compact ? "size-8 text-lg" : "size-10 text-xl",
          done && "opacity-60",
        )}
      >
        {emoji ?? "✓"}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {onOpen === undefined ? (
          <span
            className={cn("truncate text-body font-bold", done && "text-text-muted line-through")}
          >
            {title}
          </span>
        ) : (
          <button
            type="button"
            aria-label={openLabel}
            onClick={onOpen}
            className={cn(
              "truncate rounded-sm text-left text-body font-bold hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              done && "text-text-muted line-through",
            )}
          >
            {title}
          </button>
        )}
        {(done ? doneBy : (overdue ?? time ?? stars)) != null && (
          <span className="flex flex-wrap items-center gap-1.5 text-caption font-semibold text-text-muted">
            {done ? (
              <span id={ids.doneBy}>{doneBy}</span>
            ) : (
              <>
                {overdue != null && (
                  <span
                    id={ids.overdue}
                    className="rounded-pill bg-member-coral-fill px-2 font-extrabold text-member-coral-ink"
                  >
                    {overdue}
                  </span>
                )}
                {time != null && <span id={ids.time}>{time}</span>}
                {stars != null && stars > 0 && (
                  <span className="rounded-pill bg-member-sunflower-fill px-2 font-extrabold text-member-sunflower-ink">
                    ★ {stars}
                  </span>
                )}
              </>
            )}
          </span>
        )}
      </span>
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={title}
        aria-describedby={checkDescribedBy(captionId, { done, overdue, time, doneBy })}
        data-slot="touch"
        disabled={disabled}
        {...press.handlers}
        // Compact (Home's card), a 28 px circle centred in a 40 px box, as the card's progress rings are, so the column
        // of checks and rings shares one centre line (#715) and the target stays 40 px; the circle was 36 px, which
        // looked too big beside the row's text (#763).
        className={cn(
          "relative flex shrink-0 touch-manipulation items-center justify-center rounded-full select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50",
          compact ? "size-10" : "size-12",
        )}
      >
        {press.holding && (
          <svg
            aria-hidden
            viewBox="0 0 36 36"
            className="pointer-events-none absolute inset-0 size-full -rotate-90"
          >
            <circle
              cx="18"
              cy="18"
              r="17"
              fill="none"
              stroke={accent}
              strokeWidth="2"
              strokeLinecap="round"
              pathLength={100}
              className="animate-hold-ring"
            />
          </svg>
        )}
        {bursts > 0 && (
          <CheckBurst key={`burst-${String(bursts)}`} hue={accent} reach={compact ? 1.5 : 1.75} />
        )}
        <span
          key={`check-${String(bursts)}`}
          aria-hidden
          className={cn(
            "flex items-center justify-center rounded-full",
            compact ? "size-7 border-2" : "size-10 border-[3px]",
            bursts > 0 && "animate-check-pop",
          )}
          style={{
            borderColor: accent,
            backgroundColor: done && state !== "skipped" ? accent : undefined,
            color: state === "skipped" ? accent : glyph,
          }}
        >
          {state === "done" && (
            <CheckIcon className={compact ? "size-4" : "size-6"} strokeWidth={3.5} />
          )}
          {state === "pending" && (
            <HourglassIcon className={compact ? "size-3.5" : "size-5"} strokeWidth={3} />
          )}
          {state === "skipped" && (
            <SkipForwardIcon className={compact ? "size-3.5" : "size-5"} strokeWidth={3} />
          )}
        </span>
      </button>
    </div>
  );
}
