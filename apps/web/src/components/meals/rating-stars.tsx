// rating-stars.tsx: a recipe's rating as one to five stars: shown small, to the half star, for the household's average
// or a member's own, or as five buttons that set, change, or clear one's own rating.

import { StarHalfIcon, StarIcon } from "lucide-react";
import { IconButton } from "@/components/icon-button";
import { cn } from "@/lib/utils";

export interface RatingStarsProps {
  /**
   * The rating, 1 to 5, or null for none. Read-only stars take halves, such as 4.5 for an average of 4.3 rounded to the
   * nearest half (`halfStars`); the buttons take whole stars.
   */
  readonly value: number | null;
  /** The whole rating's name: "Rated 4.3 out of 5 by 3 people" when read-only, "Your rating" for the buttons. */
  readonly label: string;
  /** A star button's name, such as "4 stars"; needed with `onChange`. */
  readonly starLabel?: (stars: number) => string;
  /** Sets the rating, or clears it (null) when the current star is pressed again; read-only without it. */
  readonly onChange?: (value: number | null) => void;
}

const STARS = [1, 2, 3, 4, 5] as const;

const FILLED = "fill-current text-member-sunflower-accent";

/** The stars: filled up to the rating, in the favourite's sunflower, a half for a half; the rest outlined. */
export function RatingStars({ value, label, starLabel, onChange }: RatingStarsProps) {
  const filled = (star: number) => value !== null && star <= value;
  if (onChange === undefined) {
    return (
      <span role="img" aria-label={label} className="flex items-center gap-0.5">
        {STARS.map((star) =>
          value !== null && star - 0.5 === value ? (
            // A half star: the outline, with its left half filled over it.
            <span key={star} aria-hidden className="relative size-3.5">
              <StarIcon className="absolute inset-0 size-3.5 text-text-muted" />
              <StarHalfIcon className={cn("absolute inset-0 size-3.5", FILLED)} />
            </span>
          ) : (
            <StarIcon
              key={star}
              aria-hidden
              className={cn("size-3.5", filled(star) ? FILLED : "text-text-muted")}
            />
          ),
        )}
      </span>
    );
  }
  return (
    <div role="group" aria-label={label} className="flex items-center">
      {STARS.map((star) => (
        <IconButton
          key={star}
          label={starLabel?.(star) ?? String(star)}
          aria-pressed={value === star}
          size="sm"
          onClick={() => {
            onChange(value === star ? null : star);
          }}
        >
          <StarIcon className={cn(filled(star) ? FILLED : "text-text-muted")} />
        </IconButton>
      ))}
    </div>
  );
}
