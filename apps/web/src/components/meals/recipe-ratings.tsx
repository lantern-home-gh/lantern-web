// recipe-ratings.tsx: a recipe's ratings on its page: the household's average with how many rated, each member's own
// stars under it, and the reader's own stars to set.

import type { Buddy, MemberColor } from "@app/shared";
import { MemberAvatar } from "@/components/member-avatar";
import { RatingStars } from "@/components/meals/rating-stars";

/** One member's rating, with what their avatar needs. */
export interface RatingRow {
  readonly memberId: string;
  readonly name: string;
  readonly color: MemberColor;
  readonly emoji: string | null;
  readonly photoUrl: string | null;
  readonly buddy: Buddy | null;
  readonly stars: number;
}

/** The reader's own stars, to set or clear. */
export interface OwnRating {
  readonly value: number | null;
  /** The buttons' name and the line's words, such as "Your rating". */
  readonly label: string;
  /** A star button's name, such as "4 stars". */
  readonly starLabel: (stars: number) => string;
  readonly onChange: (stars: number | null) => void;
}

export interface RecipeRatingsProps {
  /** The household's average as the stars draw it, to the half (`halfStars`), or null while nobody has rated. */
  readonly stars: number | null;
  /** The average's stars' name, such as "Rated 4.3 out of 5 by 3 people". */
  readonly averageLabel: string;
  /** The average in words beside its stars, such as "4.3 from 3", or "Not rated yet". */
  readonly summary: string;
  /** Each member who rated, in the members' order. */
  readonly rows: readonly RatingRow[];
  /** The list's name, such as "Who rated it". */
  readonly rowsLabel: string;
  /** A member's stars' name, such as "Alex rated it 4 out of 5", which names them for screen readers. */
  readonly rowLabel: (row: RatingRow) => string;
  /** The reader's own stars; none on a display, which shows the ratings without changing them. */
  readonly own?: OwnRating;
}

/** The ratings: the average and its words, a line per member who rated, and the reader's own stars. */
export function RecipeRatings({
  stars,
  averageLabel,
  summary,
  rows,
  rowsLabel,
  rowLabel,
  own,
}: RecipeRatingsProps) {
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 text-body text-text-muted">
        {stars !== null && <RatingStars value={stars} label={averageLabel} />}
        {/* The stars' name already says it, with the count in words. */}
        <span aria-hidden={stars !== null ? true : undefined}>{summary}</span>
      </p>
      {rows.length > 0 && (
        <ul aria-label={rowsLabel} className="flex flex-wrap gap-x-4 gap-y-1.5">
          {rows.map((row) => (
            <li key={row.memberId} className="flex items-center gap-1.5">
              <MemberAvatar
                name={row.name}
                color={row.color}
                emoji={row.emoji}
                buddy={row.buddy}
                photoUrl={row.photoUrl}
                size="sm"
                decorative
              />
              <RatingStars value={row.stars} label={rowLabel(row)} />
            </li>
          ))}
        </ul>
      )}
      {own !== undefined && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body font-semibold">{own.label}</span>
          <RatingStars
            value={own.value}
            label={own.label}
            starLabel={own.starLabel}
            onChange={own.onChange}
          />
        </div>
      )}
    </div>
  );
}
