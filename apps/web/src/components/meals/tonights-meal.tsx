// tonights-meal.tsx: the meal Home's meals card leads with (SPEC Section 8.3): tonight's dinner, or else the day's first
// meal, with its thumbnail, the day's other meals in a line, Cook for a recipe with steps, and Recipe to open it.

import { BookOpenIcon, ChefHatIcon, UtensilsIcon } from "lucide-react";
import { LoadingImage } from "@/components/loading-image";
import { Button, buttonVariants } from "@/components/ui/button";
import { useMediaSrc } from "@/lib/media-src";

export interface TonightsMealProps {
  /** "Tonight" for dinner, or else the slot's name: "Breakfast". */
  readonly label: string;
  /** The meal: a recipe's title or the text planned, several joined. */
  readonly title: string;
  /** The recipe's thumbnail, a Lantern media URL; null for a recipe without a photo or for free text. */
  readonly thumbUrl: string | null;
  /** The day's other meals in a line: "Breakfast: Porridge · Lunch: Leek soup"; none leaves it out. */
  readonly others?: string;
  /** Cook mode's button, for a recipe with steps; none leaves it out. */
  readonly cook?: { readonly label: string; readonly onCook: () => void };
  /**
   * The recipe's page, for a meal that is a recipe (#1730): a link, which a plain press opens in place through
   * `onOpen`; none leaves it out.
   */
  readonly recipe?: { readonly label: string; readonly href: string; readonly onOpen: () => void };
}

/**
 * The meal, beside its thumbnail, or under it in a card too narrow for both: a muted uppercase label, the meal in the
 * card's title size, the day's other meals, and Cook and Recipe side by side.
 *
 * @param props - The meal, and its actions.
 * @param props.label - "Tonight", or the slot's name.
 * @param props.title - The meal.
 * @param props.thumbUrl - The recipe's thumbnail, or null.
 * @param props.others - The day's other meals in a line.
 * @param props.cook - Cook mode's button, for a recipe with steps.
 * @param props.recipe - The recipe page's link, for a meal that is a recipe.
 */
export function TonightsMeal({ label, title, thumbUrl, others, cook, recipe }: TonightsMealProps) {
  const media = useMediaSrc();
  return (
    // The words keep at least 9rem: on a 1280 by 800 display the middle column, at the display's type size, left them
    // about 100 px beside the thumbnail, and clipped "Chickpea" mid-word. Short of that, they wrap under it.
    <div className="flex flex-wrap gap-3">
      {thumbUrl === null ? (
        <span
          aria-hidden
          className="flex aspect-[4/3] w-26 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-text-muted"
        >
          <UtensilsIcon className="size-6" />
        </span>
      ) : (
        // Lantern's own thumbnail, already sized (#240).
        <LoadingImage
          src={media(thumbUrl)}
          alt=""
          width={104}
          height={78}
          className="aspect-[4/3] w-26 shrink-0 rounded-xl object-cover"
        />
      )}
      <div className="flex min-w-36 flex-1 flex-col gap-0.5">
        <span className="text-caption font-extrabold tracking-wide text-text-muted uppercase">
          {label}
        </span>
        <span className="line-clamp-2 text-title">{title}</span>
        {others !== undefined && (
          <span className="line-clamp-2 text-body text-text-muted">{others}</span>
        )}
        {(cook !== undefined || recipe !== undefined) && (
          <div className="mt-1.5 flex flex-wrap gap-2">
            {cook !== undefined && (
              <Button size="sm" onClick={cook.onCook}>
                <ChefHatIcon data-icon="inline-start" />
                {cook.label}
              </Button>
            )}
            {recipe !== undefined && (
              <a
                href={recipe.href}
                className={buttonVariants({ size: "sm", variant: "outline" })}
                onClick={(event) => {
                  // A modified press keeps the browser's own way, such as a new tab.
                  const modified =
                    event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0;
                  if (modified) return;
                  event.preventDefault();
                  recipe.onOpen();
                }}
              >
                <BookOpenIcon data-icon="inline-start" />
                {recipe.label}
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
