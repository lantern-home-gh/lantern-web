// screensaver-card.tsx: one of the screensaver's dashboard cards as its corner draws it: white type on the corner's
// gradient, right-aligned, each group a small heading over its lines. The display feeds it; the gallery draws it.
"use client";

import type { SaverCard } from "@/app/display/screensaver-cards-choice";
import { cn } from "@/lib/utils";

/** How long a card takes to crossfade to the next, or to its new self. */
export const SAVER_CARD_FADE_MS = 1_000;

export interface ScreensaverCardViewProps {
  readonly card: SaverCard;
  readonly className?: string;
}

/**
 * The card: for each group, its heading in small capitals, then its lines, each with its lead (a time, an emoji) in
 * tabular figures before the text. Pointer events pass through, as the rest of the corner's do; the corner crossfades
 * it (`Crossfade`).
 *
 * @param props - The card and its place.
 * @param props.card - The card.
 * @param props.className - Its place in the corner.
 * @returns The card.
 */
export function ScreensaverCardView({ card, className }: ScreensaverCardViewProps) {
  return (
    <div
      data-testid="screensaver-card"
      data-card={card.kind}
      className={cn(
        "flex max-w-md min-w-0 flex-col items-end gap-4 text-right text-white",
        className,
      )}
    >
      {card.groups.map((group) => (
        <div key={group.title} className="flex max-w-full min-w-0 flex-col items-end gap-1">
          <p className="text-caption font-extrabold tracking-wide text-white/80 uppercase">
            {group.title}
          </p>
          <ul className="flex max-w-full min-w-0 flex-col items-end gap-1">
            {group.lines.map((line, index) => (
              <li
                key={`${line.text}-${String(index)}`}
                className="flex max-w-full min-w-0 items-baseline gap-3 text-title font-semibold"
              >
                {line.lead !== null && (
                  <span className="shrink-0 text-white/80 tabular-nums">{line.lead}</span>
                )}
                <span className="truncate">{line.text}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
