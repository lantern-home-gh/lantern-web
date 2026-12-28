// countdown-chip.tsx: a countdown in a header: its emoji, title, and how long is left, as a pill that opens the
// countdowns. The caller words the text, so plurals and "today" come from the messages.
"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface CountdownChipProps {
  /** The countdown's emoji, or `null` for the default hourglass. */
  readonly emoji: string | null;
  /** The title with the time left, such as "Beach in 12 days". */
  readonly text: string;
  readonly onClick: () => void;
  readonly className?: string;
}

/** The chip: a white pill (an outline button in semibold) that never wraps, truncating a long title. */
export function CountdownChip({ emoji, text, onClick, className }: CountdownChipProps) {
  return (
    <Button
      type="button"
      variant="outline"
      className={cn("max-w-full min-w-0 shrink rounded-full bg-surface font-semibold", className)}
      onClick={onClick}
    >
      <span aria-hidden>{emoji ?? "⏳"}</span>
      <span className="truncate">{text}</span>
    </Button>
  );
}
