// meal-card.tsx: one meal in the planner (SPEC Section 8.8): a recipe with its thumbnail and title, or a plain card for
// a meal written as words, with who it is for; a dashed outline while a change waits for the server.
"use client";

import type { Buddy, MemberColor } from "@app/shared";
import { UtensilsIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { LoadingImage } from "@/components/loading-image";
import { MemberAvatar } from "@/components/member-avatar";
import { cn, pendingOutline } from "@/lib/utils";
import { useMediaSrc } from "@/lib/media-src";

export interface MealCardProps {
  readonly title: string;
  /**
   * The recipe's thumbnail, a Lantern media URL (`/api/v1/media/…`, never another site's); null for a recipe without
   * a photo. Left out for a free-text meal, which is a plain card.
   */
  readonly thumbUrl?: string | null;
  /** Who it is for. */
  readonly members?: readonly {
    readonly name: string;
    readonly color: MemberColor;
    readonly emoji: string | null;
    readonly photoUrl?: string | null;
    readonly buddy?: Buddy | null;
  }[];
  /**
   * A recipe deleted since it was planned: struck through, as SPEC Section 6.8 keeps the entry, and said in words for
   * screen readers, which don't announce the line.
   */
  readonly deleted?: boolean;
  readonly pending?: boolean;
  /** Makes the card a button, such as one that opens the meal's editor. */
  readonly onSelect?: () => void;
  /** A key the screen finds the card by to give it the focus, as `data-meal-focus`, such as after the editor closes. */
  readonly focusKey?: string;
  readonly className?: string;
}

/**
 * A meal's card: a recipe on the surface with a 40 px thumbnail beside its title, or free text on a dashed muted card,
 * with the members' avatars under them across the card, wrapping in a narrow day.
 */
export function MealCard({
  title,
  thumbUrl,
  members = [],
  deleted = false,
  pending = false,
  onSelect,
  focusKey,
  className,
}: MealCardProps) {
  const t = useTranslations("app.meals");
  const media = useMediaSrc();
  const recipe = thumbUrl !== undefined;
  const Root = onSelect === undefined ? "div" : "button";
  return (
    <Root
      type={onSelect === undefined ? undefined : "button"}
      onClick={onSelect}
      data-pending={pending ? "" : undefined}
      data-meal-focus={focusKey}
      className={cn(
        "flex w-full flex-col gap-1.5 rounded-xl text-left text-text",
        recipe
          ? "border border-border bg-surface p-1.5 shadow-sm"
          : "border border-dashed border-border bg-surface-muted px-2.5 py-2",
        onSelect !== undefined &&
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        pendingOutline(pending),
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        {recipe &&
          (thumbUrl === null ? (
            <span
              aria-hidden
              className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-text-muted"
            >
              <UtensilsIcon className="size-4" />
            </span>
          ) : (
            // Lantern's own thumbnail, already sized (#240).
            <LoadingImage
              src={media(thumbUrl)}
              alt=""
              width={40}
              height={40}
              className="size-10 shrink-0 rounded-lg object-cover"
            />
          ))}
        <span
          className={cn(
            "line-clamp-2 min-w-0 flex-1 text-sm leading-tight font-bold",
            deleted && "font-medium text-text-muted line-through",
          )}
        >
          {title}
          {deleted && <span className="sr-only"> {t("recipeDeleted")}</span>}
        </span>
      </span>
      {members.length > 0 && (
        // The card's full width, wrapping: beside the thumbnail, a narrow day's column has room for one avatar, and a
        // row that doesn't wrap ran across the card's edge into the next day (#412).
        <span className="flex flex-wrap gap-1">
          {members.map((member) => (
            <MemberAvatar
              key={member.name}
              size="sm"
              name={member.name}
              color={member.color}
              emoji={member.emoji}
              photoUrl={member.photoUrl}
              buddy={member.buddy}
              className="size-5"
            />
          ))}
        </span>
      )}
    </Root>
  );
}
