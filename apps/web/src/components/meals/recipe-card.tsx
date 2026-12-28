// recipe-card.tsx: one recipe in the recipe box.

// Its photo (Lantern's own thumbnail) or a placeholder in a member colour, the title as the card's link, a line of
// facts, the household's average rating and when it was last made, its tags, and a favourite star over the photo.
"use client";

import { MEMBER_COLORS } from "@app/shared";
import { StarIcon, UtensilsIcon } from "lucide-react";
import type { MouseEvent } from "react";
import { IconButton } from "@/components/icon-button";
import { LoadingImage } from "@/components/loading-image";
import { RatingStars } from "@/components/meals/rating-stars";
import { cn } from "@/lib/utils";
import { useMediaSrc } from "@/lib/media-src";

export interface RecipeCardProps {
  readonly title: string;
  /** The recipe's own address; a plain click calls `onOpen` instead of loading it. */
  readonly href: string;
  readonly onOpen: () => void;
  /** The thumbnail, a Lantern media URL (`/api/v1/media/…`, never another site's); null for a placeholder. */
  readonly thumbUrl: string | null;
  /** A line of facts, such as "recipes.example.com · 35 min · Serves 4". */
  readonly meta: string;
  /** The household's average to the half star (`halfStars`), as small stars; none for null, while nobody rated. */
  readonly rating?: number | null;
  /** The stars' name, such as "Rated 4.3 out of 5 by 3 people". */
  readonly ratingLabel?: string;
  /** When it was last made, such as "Last made 2 weeks ago" or "Not made yet". */
  readonly made?: string;
  readonly tags: readonly string[];
  readonly favorite: boolean;
  /** The star's accessible name, such as "Favourite: Chickpea curry". */
  readonly favoriteLabel: string;
  /** Toggles the favourite; without it the star only shows a favourite, as for a child. */
  readonly onFavoriteChange?: (favorite: boolean) => void;
}

/**
 * A member colour for a recipe without a photo, the same one every time for the same title.
 *
 * @param title - The recipe's title.
 * @returns The colour's name.
 */
function placeholderColor(title: string): (typeof MEMBER_COLORS)[number] {
  let hash = 0;
  // Kept to 32 bits, as `>>> 0` would, without bit operators.
  for (const char of title) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 2 ** 32;
  return MEMBER_COLORS[hash % MEMBER_COLORS.length] ?? "slate";
}

/** A recipe's card. The whole card opens the recipe, through its title's link; the star is a button of its own. */
export function RecipeCard({
  title,
  href,
  onOpen,
  thumbUrl,
  meta,
  rating = null,
  ratingLabel = "",
  made,
  tags,
  favorite,
  favoriteLabel,
  onFavoriteChange,
}: RecipeCardProps) {
  const media = useMediaSrc();
  const color = placeholderColor(title);
  return (
    <article className="relative flex w-full flex-col overflow-hidden rounded-card border border-border bg-surface shadow-sm has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring">
      {thumbUrl === null ? (
        <span
          aria-hidden
          className="flex aspect-[4/3] items-center justify-center"
          style={{
            background: `var(--member-${color}-fill)`,
            color: `var(--member-${color}-ink)`,
          }}
        >
          <UtensilsIcon className="size-8" />
        </span>
      ) : (
        // Lantern's own thumbnail, already sized (#240).
        <LoadingImage
          src={media(thumbUrl)}
          alt=""
          width={480}
          height={360}
          className="aspect-[4/3] w-full object-cover"
        />
      )}
      <div className="flex flex-col gap-1.5 p-3.5">
        <h2 className="text-title">
          <a
            href={href}
            className="outline-none after:absolute after:inset-0"
            onClick={(event: MouseEvent<HTMLAnchorElement>) => {
              // A modified click (a new tab) keeps the browser's own behaviour.
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              onOpen();
            }}
          >
            {title}
          </a>
        </h2>
        {meta !== "" && <span className="text-caption text-text-muted tabular-nums">{meta}</span>}
        {(rating !== null || made !== undefined) && (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-text-muted">
            {rating !== null && <RatingStars value={rating} label={ratingLabel} />}
            {made}
          </span>
        )}
        {tags.length > 0 && (
          <span className="flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="rounded-pill bg-surface-muted px-2.5 py-0.5 text-caption font-bold text-text-muted"
              >
                {tag}
              </span>
            ))}
          </span>
        )}
      </div>
      {onFavoriteChange !== undefined ? (
        <IconButton
          label={favoriteLabel}
          aria-pressed={favorite}
          variant="outline"
          className="absolute top-2.5 right-2.5 z-10 rounded-pill bg-surface/90"
          onClick={() => {
            onFavoriteChange(!favorite);
          }}
        >
          <StarIcon className={cn(favorite && "fill-current text-member-sunflower-accent")} />
        </IconButton>
      ) : (
        favorite && (
          <span
            role="img"
            aria-label={favoriteLabel}
            className="absolute top-2.5 right-2.5 flex size-8 items-center justify-center rounded-pill bg-surface/90 text-member-sunflower-accent"
          >
            <StarIcon className="size-4 fill-current" />
          </span>
        )
      )}
    </article>
  );
}
