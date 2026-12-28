// recipe-box.tsx: the recipe box, shared with the display through `surface`: a search, filter chips, and a grid of
// recipe cards, with Add recipe in the app and a QR code to it on a display. The filters live in the address.
"use client";

import { Temporal, type RecipeSummary } from "@app/shared";
import {
  ChevronDownIcon,
  HistoryIcon,
  PlusIcon,
  SearchIcon,
  StarIcon,
  TagIcon,
} from "lucide-react";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Chip } from "@/components/chip";
import { FloatingActionButton } from "@/components/floating-action-button";
import { madeAgo } from "@/components/meals/made-ago";
import { RecipeCard } from "@/components/meals/recipe-card";
import { QrCode } from "@/components/qr-code";
import { LoadingCards } from "@/components/loading-skeletons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { navigate, screenPath, type Surface } from "@/lib/navigation";
import { useRecipes } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/document-title";
import { cn } from "@/lib/utils";
import { MealsTabs } from "../meals-tabs";
import { takeBoxFocus } from "./box-focus";
import { filterRecipes, resultsStatus, topTags, type RecipeFilter } from "./filter";
import { useFormatMinutes } from "./minutes";
import { addRecipeTarget } from "./qr";
import { halfStars } from "./recipe-marks";
import { useSetFavorite } from "./recipe-writes";

/** Never changes after load; the origin is read once. */
const subscribeNever = () => () => undefined;

/**
 * The page's origin, for the display's Add a recipe code; empty in the server's render, so the first client render
 * matches it.
 *
 * @returns The origin, such as `https://lantern.example.com`, or "".
 */
function useOrigin(): string {
  return useSyncExternalStore(
    subscribeNever,
    () => window.location.origin,
    () => "",
  );
}

/** How many tags the Tags menu lists, commonest first; the rest are still found by searching. */
const TAG_MENU = 50;

export interface RecipeBoxProps {
  readonly surface: Surface;
  /** Whether recipes can be added and favourites changed without a PIN (`activities.write`). */
  readonly canEdit: boolean;
  /** The display's PIN prompt; undefined in the app, where the stars are buttons only with `canEdit`. */
  readonly requestPin?: (action: () => void) => void;
}

/**
 * The recipe box: a search over titles, tags, and ingredients; chips for favourites and recipes not made lately, and
 * a Tags menu (#1712); and a grid of recipe cards that open their recipe. The search and chips live in the address (`?q=`,
 * `?tag=`, `?favorites=1`, `?notMadeLately=1`), replaced as they change.
 *
 * Side effects: a star sets the recipe's favourite (PATCH /recipes/:id); Add recipe opens the editor. Takes the focus as
 * it mounts when a recipe's delete asked for it (`requestBoxFocus`).
 */
export function RecipeBox({ surface, canEdit, requestPin }: RecipeBoxProps) {
  const t = useTranslations("app.recipes");
  const meals = useTranslations("app.meals");
  // The box's heading is Meals, with Week | Recipes picking the box: the browser's tab names it as that switch does.
  useDocumentTitle(meals("views.recipes"));
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const search = useSearchParams();
  const recipes = useRecipes();
  const setFavorite = useSetFavorite();
  const formatMinutes = useFormatMinutes();
  const filter: RecipeFilter = {
    query: search.get("q") ?? "",
    tag: search.get("tag"),
    favorites: search.get("favorites") === "1",
    notMadeLately: search.get("notMadeLately") === "1",
  };
  const today = Temporal.Now.plainDateISO(timeZone);
  const box = recipes.data ?? [];
  const shown = filterRecipes(box, filter, today);
  const tags = topTags(box, TAG_MENU);
  const status = resultsStatus(box.length, shown.length);
  const canWrite = canEdit || requestPin !== undefined;
  const addPath = screenPath(surface, "meals", "recipes", "new");
  const origin = useOrigin();
  // A recipe deleted from its page comes back here with the focus nowhere, the page that had it gone (#1396): the
  // heading takes it in the app, and the box itself on a display, which shows no heading.
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (takeBoxFocus()) (headingRef.current ?? sectionRef.current)?.focus();
  }, []);

  // Filters replace the page's entry rather than adding one, so Back leaves the box instead of undoing a keystroke.
  const setFilter = (next: Partial<RecipeFilter>) => {
    const merged = { ...filter, ...next };
    const query = new URLSearchParams();
    if (merged.query !== "") query.set("q", merged.query);
    if (merged.tag !== null) query.set("tag", merged.tag);
    if (merged.favorites) query.set("favorites", "1");
    if (merged.notMadeLately) query.set("notMadeLately", "1");
    const text = query.toString();
    navigate(`${screenPath(surface, "meals", "recipes")}${text === "" ? "" : `?${text}`}`, {
      replace: true,
    });
  };
  const meta = (recipe: RecipeSummary) =>
    [
      recipe.sourceHost,
      recipe.totalMinutes === null ? null : formatMinutes(recipe.totalMinutes),
      t("servings.value", { count: recipe.servings }),
    ]
      .filter((part) => part !== null)
      .join(" · ");

  return (
    <section
      ref={sectionRef}
      aria-label={t("title")}
      tabIndex={surface === "app" ? undefined : -1}
      className="flex min-h-0 flex-1 flex-col gap-4 outline-none"
    >
      <div className="flex flex-wrap items-center gap-3">
        {surface === "app" && (
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="rounded-sm text-title outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {meals("title")}
          </h1>
        )}
        <MealsTabs surface={surface} active="recipes" />
        <label className="flex h-10 w-full items-center gap-2 rounded-pill bg-input px-3.5 text-text-muted sm:ml-auto sm:w-80">
          <SearchIcon aria-hidden className="size-4 shrink-0" />
          <input
            type="search"
            aria-label={t("search")}
            placeholder={t("search")}
            value={filter.query}
            onChange={(event) => {
              setFilter({ query: event.target.value });
            }}
            className="min-w-0 flex-1 bg-transparent text-body text-text outline-none placeholder:text-text-muted"
          />
        </label>
        {/* The editor is the app's alone; #253 shows the display a QR code to it. */}
        {surface === "app" && canEdit && (
          <Button
            className="hidden md:inline-flex"
            onClick={() => {
              navigate(addPath);
            }}
          >
            <PlusIcon data-icon="inline-start" />
            {t("add")}
          </Button>
        )}
      </div>
      <div role="group" aria-label={t("filters")} className="flex flex-wrap gap-2">
        <Chip
          pressed={!filter.favorites && !filter.notMadeLately && filter.tag === null}
          onPressedChange={() => {
            setFilter({ tag: null, favorites: false, notMadeLately: false });
          }}
        >
          {t("all")}
        </Chip>
        <Chip
          pressed={filter.favorites}
          leading={<StarIcon className="size-3.5" />}
          onPressedChange={(favorites) => {
            setFilter({ favorites });
          }}
        >
          {t("favorites")}
        </Chip>
        <Chip
          pressed={filter.notMadeLately}
          leading={<HistoryIcon className="size-3.5" />}
          onPressedChange={(notMadeLately) => {
            setFilter({ notMadeLately });
          }}
        >
          {t("notMadeLately")}
        </Chip>
        {/* One menu rather than a chip per tag, which took a phone's first screen (#1712). */}
        {tags.length > 0 && (
          <TagMenu
            tags={tags}
            chosen={filter.tag}
            label={t("tags")}
            anyLabel={t("anyTag")}
            onChoose={(tag) => {
              setFilter({ tag });
            }}
          />
        )}
      </div>
      {/* One live region, mounted throughout, so what a search or chip leaves is announced: the no-match line on
          screen, or the count for screen readers alone. */}
      <p
        role="status"
        className={status.kind === "noMatch" ? "text-body text-text-muted" : "sr-only"}
      >
        {status.kind === "noMatch" && t("noMatch")}
        {status.kind === "count" && t("results", { count: status.count })}
      </p>
      {recipes.data === undefined ? (
        recipes.isPending ? (
          <LoadingCards label={t("loading")} />
        ) : (
          <p role="status" className="text-body text-text-muted">
            {t("unavailable")}
          </p>
        )
      ) : shown.length === 0 ? (
        box.length === 0 && <p className="text-body text-text-muted">{t("empty")}</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
          {shown.map((recipe) => {
            const href = screenPath(surface, "meals", "recipes", recipe.id);
            return (
              <li key={recipe.id} className="flex">
                <RecipeCard
                  title={recipe.title}
                  href={href}
                  onOpen={() => {
                    navigate(href);
                  }}
                  thumbUrl={recipe.photo?.thumbUrl ?? null}
                  meta={meta(recipe)}
                  rating={halfStars(recipe.ratingSummary.average)}
                  ratingLabel={
                    recipe.ratingSummary.average === null
                      ? ""
                      : t("rating.average", {
                          average: recipe.ratingSummary.average,
                          count: recipe.ratingSummary.count,
                        })
                  }
                  made={
                    recipe.lastMadeOn === null
                      ? t("history.never")
                      : t("history.lastMade", { when: madeAgo(recipe.lastMadeOn, today, locale) })
                  }
                  tags={recipe.tags}
                  favorite={recipe.favorite}
                  favoriteLabel={t("favoriteLabel", { title: recipe.title })}
                  onFavoriteChange={
                    canWrite
                      ? (favorite) => {
                          const set = () => {
                            setFavorite.mutate({ id: recipe.id, favorite });
                          };
                          if (canEdit) set();
                          else requestPin?.(set);
                        }
                      : undefined
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
      {/* A display can't open the editor (it never navigates away): a phone scans this to add one in the app. */}
      {surface === "display" && origin !== "" && (
        <aside
          aria-label={t("qr.add")}
          className="flex flex-wrap items-center gap-4 self-start rounded-card border border-dashed border-border bg-surface p-4"
        >
          <QrCode value={addRecipeTarget(origin)} label={t("qr.addLabel")} size={120} />
          <div className="flex max-w-60 flex-col gap-1">
            <h2 className="text-title">{t("qr.add")}</h2>
            <p className="text-body text-text-muted">{t("qr.addHint")}</p>
          </div>
        </aside>
      )}
      {surface === "app" && canEdit && (
        <FloatingActionButton
          label={t("add")}
          className="md:hidden"
          onClick={() => {
            navigate(addPath);
          }}
        >
          <PlusIcon />
        </FloatingActionButton>
      )}
    </section>
  );
}

/**
 * The Tags menu: a chip-shaped button naming the chosen tag, or Tags, that opens every tag, commonest first, with Any
 * tag to clear it. Pressed-looking while a tag filters, as a chip is.
 *
 * @param props - The tags, the chosen one, and the words.
 * @param props.tags - The tags, commonest first.
 * @param props.chosen - The tag filtering the box, or null.
 * @param props.label - The button's word, Tags.
 * @param props.anyLabel - The clearing choice's words, Any tag.
 * @param props.onChoose - Called with the tag chosen, or null for Any tag.
 */
function TagMenu({
  tags,
  chosen,
  label,
  anyLabel,
  onChoose,
}: {
  readonly tags: readonly string[];
  readonly chosen: string | null;
  readonly label: string;
  readonly anyLabel: string;
  readonly onChoose: (tag: string | null) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            className={cn(
              "rounded-full bg-surface pr-3 pl-3 font-semibold",
              chosen !== null &&
                "border-transparent bg-foreground text-background hover:bg-foreground hover:text-background",
            )}
            aria-label={chosen === null ? label : `${label}: ${chosen}`}
          />
        }
      >
        <TagIcon data-icon="inline-start" className="size-3.5" />
        {chosen ?? label}
        <ChevronDownIcon data-icon="inline-end" className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 min-w-48 overflow-y-auto">
        <DropdownMenuRadioGroup
          value={chosen ?? ""}
          onValueChange={(value: string) => {
            onChoose(value === "" ? null : value);
          }}
        >
          <DropdownMenuRadioItem value="" closeOnClick>
            {anyLabel}
          </DropdownMenuRadioItem>
          <DropdownMenuSeparator />
          {tags.map((tag) => (
            <DropdownMenuRadioItem key={tag} value={tag} closeOnClick>
              {tag}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
