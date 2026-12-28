// recipe-detail.tsx: one recipe, shared with the display through `surface`.

// Its photo, title, and source (a QR code on a display), when it was last made, its ratings (the average, each
// member's, and one's own), times, tags, Made it, a favourite, and delete, then its ingredients, scaled by a servings
// stepper (`?servings=`), its numbered method, its notes (edited in place), and its Made it log.
"use client";

import { Temporal, type RecipeCook } from "@app/shared";
import {
  ChefHatIcon,
  CookingPotIcon,
  PencilIcon,
  ShoppingBasketIcon,
  StarIcon,
  UtensilsIcon,
} from "lucide-react";
import { useLocale, useTimeZone, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { CookLog } from "@/components/meals/cook-log";
import { LoadingImage } from "@/components/loading-image";
import { IngredientList } from "@/components/meals/ingredient-list";
import { madeAgo } from "@/components/meals/made-ago";
import { QrCode } from "@/components/qr-code";
import { RecipeRatings, type RatingRow } from "@/components/meals/recipe-ratings";
import { ServingsStepper } from "@/components/meals/servings-stepper";
import { StepList } from "@/components/meals/step-list";
import { Button } from "@/components/ui/button";
import { navigate, screenPath, type Surface } from "@/lib/navigation";
import { useMe, useMembers, useProductNames, useRecipe } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useMediaSrc } from "@/lib/media-src";
import { useDocumentTitle } from "@/lib/document-title";
import { focusTargetAfter } from "@/lib/use-focus-handoff";
import { ConfirmDialog } from "../../family/dialogs";
import { ToGroceryDialog } from "../to-grocery-dialog";
import { requestBoxFocus } from "./box-focus";
import { CookMode } from "./cook-mode";
import { MadeItDialog } from "./made-it-dialog";
import { halfStars } from "./recipe-marks";
import { sourceTarget } from "./qr";
import { useFormatMinutes } from "./minutes";
import { RecipePageHeader, RecipeNotLoaded } from "./recipe-header";
import { RecipeNotes } from "./recipe-notes";
import {
  useAddCook,
  useDeleteRecipe,
  useRemoveCook,
  useRateRecipe,
  useSetFavorite,
  useUpdateRecipe,
} from "./recipe-writes";

export interface RecipeDetailProps {
  readonly surface: Surface;
  readonly id: string;
  /** Whether Made it, the favourite, and the notes need no PIN (`activities.write`); ratings are each one's own. */
  readonly canEdit: boolean;
  /** Whether the recipe and its Made it entries can be removed without a PIN (`records.delete`). */
  readonly canDelete: boolean;
  /** Whether its ingredients can go on a grocery list without a PIN (`lists.write`). */
  readonly canAddToGroceries?: boolean;
  /** The display's PIN prompt; undefined in the app, where the controls show only with the rights above. */
  readonly requestPin?: (action: () => void) => void;
  /** Whether a display stands in portrait, where cook mode shows the steps and the ingredients in turn. */
  readonly portrait?: boolean;
}

/**
 * The servings in the address, when they are a whole number a recipe allows.
 *
 * @param text - `?servings=`.
 * @returns The number, or null to use the recipe's own.
 */
function parseServings(text: string | null): number | null {
  if (text === null || !/^\d{1,3}$/.test(text)) return null;
  const value = Number(text);
  return value >= 1 && value <= 100 ? value : null;
}

/**
 * One recipe.
 *
 * Side effects: Cook opens cook mode, which keeps the screen on; Add to grocery list adds its ingredients at the
 * servings shown (POST /meal-plan/to-grocery); Edit opens the editor (the app only); Made it records a day (POST
 * /recipes/:id/cooks) and the log's remove button, after a confirmation, removes one (DELETE
 * /recipes/:id/cooks/:cookId); the star sets the favourite and the notes change, through PATCH /recipes/:id, and the
 * signed-in member's own stars through PUT or DELETE /recipes/:id/rating, each shown at once; Delete, after a
 * confirmation, deletes the recipe (DELETE /recipes/:id) and goes back to the box, which takes the focus. Removing a
 * log entry hands the focus to the entry beside it, or the recipe's title.
 */
export function RecipeDetail({
  surface,
  id,
  canEdit,
  canDelete,
  canAddToGroceries = false,
  requestPin,
  portrait = false,
}: RecipeDetailProps) {
  const media = useMediaSrc();
  const t = useTranslations("app.recipes");
  const groceryT = useTranslations("app.meals.toGrocery");
  const locale = useLocale();
  const timeZone = useTimeZone() ?? "UTC";
  const search = useSearchParams();
  const recipe = useRecipe(id);
  useDocumentTitle(recipe.data?.title);
  // Every member, those since deactivated too, so old entries still say who recorded them.
  const members = useMembers("all");
  // Who rates: the signed-in member, in the app only; a display shows the ratings without changing them (#1804).
  const me = useMe(surface === "app");
  const raterId = surface === "app" ? (me.data?.member?.id ?? null) : null;
  const productNames = useProductNames();
  const setFavorite = useSetFavorite();
  // Shown at once, as the favourite is (#1794).
  const rateRecipe = useRateRecipe();
  const updateRecipe = useUpdateRecipe();
  const deleteRecipe = useDeleteRecipe();
  const addCook = useAddCook();
  const removeCook = useRemoveCook();
  const formatMinutes = useFormatMinutes();
  const [confirming, setConfirming] = useState(false);
  // The dialog gets a new key each time it opens, so it starts from today with no note.
  const [madeIt, setMadeIt] = useState({ open: false, key: 0 });
  // The entry being removed outlives its dialog's open state, so the closing dialog keeps its words.
  const [removing, setRemoving] = useState<RecipeCook | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  // The entry removed, with the log's order before, so the focus can go to the entry beside it as the question closes:
  // the button that opened it leaves with the entry (#1396). With no entry left the log goes, and the recipe's title,
  // over its "last made", takes the focus.
  const removedRef = useRef<{ readonly before: readonly string[]; readonly id: string } | null>(
    null,
  );
  const logColumnRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const besideRemoved = () => {
    const removed = removedRef.current;
    if (removed === null) return null;
    const column = logColumnRef.current;
    return (
      (column === null ? null : focusTargetAfter(column, removed.before, removed.id)) ??
      titleRef.current
    );
  };
  // Adding the recipe to groceries at the servings shown (MEAL-4), with a key per opening.
  const [grocery, setGrocery] = useState({ open: false, key: 0 });
  // Cook mode needs no rights: it only reads the recipe.
  const [cooking, setCooking] = useState(false);
  const today = Temporal.Now.plainDateISO(timeZone);
  const formatDay = (day: Temporal.PlainDate) =>
    day.toLocaleString(locale, { day: "numeric", month: "short", year: "numeric" });
  const boxPath = screenPath(surface, "meals", "recipes");
  const run = (allowed: boolean, action: () => void) => {
    if (allowed) action();
    else requestPin?.(action);
  };

  const header = <RecipePageHeader surface={surface} />;
  if (recipe.data === undefined) {
    return <RecipeNotLoaded surface={surface} pending={recipe.isPending} error={recipe.error} />;
  }

  const { data } = recipe;
  const servings = parseServings(search.get("servings")) ?? data.servings;
  const setServings = (value: number) => {
    const query = new URLSearchParams(window.location.search);
    if (value === data.servings) query.delete("servings");
    else query.set("servings", String(value));
    const text = query.toString();
    navigate(`${screenPath(surface, "meals", "recipes", id)}${text === "" ? "" : `?${text}`}`, {
      replace: true,
    });
  };
  const times = [
    data.prepMinutes === null ? null : t("times.prep", { time: formatMinutes(data.prepMinutes) }),
    data.cookMinutes === null ? null : t("times.cook", { time: formatMinutes(data.cookMinutes) }),
    data.totalMinutes === null
      ? null
      : t("times.total", { time: formatMinutes(data.totalMinutes) }),
  ].filter((time) => time !== null);
  const canWrite = canEdit || requestPin !== undefined;
  // Each member who rated, in the members' order, so the reader's own row lands in its place the moment it's pressed.
  const ratingRows: RatingRow[] = (members.data ?? []).flatMap((member) => {
    const rating = data.ratings.find((row) => row.memberId === member.id);
    return rating === undefined
      ? []
      : [
          {
            memberId: member.id,
            name: member.name,
            color: member.color,
            emoji: member.avatarEmoji,
            photoUrl: member.avatarUrl ?? null,
            buddy: member.buddyId ?? null,
            stars: rating.stars,
          },
        ];
  });
  const canGrocery = canAddToGroceries || requestPin !== undefined;
  const canRemove = canDelete || requestPin !== undefined;
  const history =
    data.lastMadeOn === null
      ? t("history.never")
      : [
          t("history.lastMade", { when: madeAgo(data.lastMadeOn, today, locale) }),
          t("history.times", { count: data.timesMade }),
        ].join(" · ");

  return (
    // A long word, such as a link pasted into a step, wraps rather than widening the page.
    <section aria-label={data.title} className="flex flex-col gap-6 wrap-break-word">
      {header}
      <div className="flex flex-wrap gap-6">
        {data.photo === null ? (
          <span
            aria-hidden
            className="flex aspect-[4/3] max-w-115 min-w-0 flex-[1_1_22rem] items-center justify-center rounded-card bg-surface-muted text-text-muted"
          >
            <UtensilsIcon className="size-10" />
          </span>
        ) : (
          // Lantern's own display rendition (#240). NOTE: min-w-0, since max-w-115 replaces the images' max-width: 100%,
          // and a flex item can't otherwise shrink below its own width: the photo held the page at 460 px on a phone,
          // which then scrolled sideways.
          <LoadingImage
            src={media(data.photo.displayUrl)}
            alt=""
            width={data.photo.width}
            height={data.photo.height}
            className="aspect-[4/3] max-w-115 min-w-0 flex-[1_1_22rem] rounded-card object-cover"
          />
        )}
        <div className="flex min-w-0 flex-[999_1_22rem] flex-col gap-3.5">
          <div className="flex flex-col gap-1">
            <h2
              ref={titleRef}
              tabIndex={-1}
              className="rounded-sm text-date outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {data.title}
            </h2>
            {data.sourceHost !== null &&
              data.sourceUrl !== null &&
              (surface === "app" ? (
                <a
                  href={data.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="self-start text-body font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {t("from", { host: data.sourceHost })}
                </a>
              ) : (
                // The display can't open another site (DSP-5): the link is a code a phone scans.
                <span className="flex flex-col gap-2">
                  <span className="text-body text-text-muted">
                    {t("from", { host: data.sourceHost })}
                  </span>
                  {sourceTarget(data.sourceUrl) !== null && (
                    <QrCode
                      value={sourceTarget(data.sourceUrl) ?? ""}
                      label={t("qr.source", { host: data.sourceHost })}
                      size={120}
                    />
                  )}
                </span>
              ))}
            <p className="text-body text-text-muted">{history}</p>
            <RecipeRatings
              stars={halfStars(data.ratingSummary.average)}
              averageLabel={
                data.ratingSummary.average === null
                  ? ""
                  : t("rating.average", {
                      average: data.ratingSummary.average,
                      count: data.ratingSummary.count,
                    })
              }
              summary={
                data.ratingSummary.average === null
                  ? t("rating.none")
                  : t("rating.from", {
                      average: data.ratingSummary.average,
                      count: data.ratingSummary.count,
                    })
              }
              rows={ratingRows}
              rowsLabel={t("rating.members")}
              rowLabel={(row) => t("rating.member", { name: row.name, stars: row.stars })}
              {...(raterId === null
                ? {}
                : {
                    own: {
                      value: data.ratingSummary.mine,
                      label: t("rating.yours"),
                      starLabel: (stars: number) => t("rating.star", { stars }),
                      onChange: (stars: number | null) => {
                        rateRecipe.mutate({ id, memberId: raterId, stars });
                      },
                    },
                  })}
            />
          </div>
          {times.length > 0 && (
            <ul aria-label={t("times.label")} className="flex flex-wrap gap-2">
              {times.map((time, index) => (
                <li
                  key={time}
                  className={cn(
                    "rounded-pill px-3 py-1.5 text-caption font-bold",
                    index === times.length - 1 && data.totalMinutes !== null
                      ? "bg-primary text-primary-foreground"
                      : "bg-surface-muted",
                  )}
                >
                  {time}
                </li>
              ))}
            </ul>
          )}
          {data.tags.length > 0 && (
            <ul aria-label={t("tags")} className="flex flex-wrap gap-1.5">
              {data.tags.map((tag) => (
                <li
                  key={tag}
                  className="rounded-pill border border-border px-2.5 py-0.5 text-caption font-bold text-text-muted"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}
          {(canWrite || canRemove || canGrocery || data.steps.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {data.steps.length > 0 && (
                <Button
                  onClick={() => {
                    setCooking(true);
                  }}
                >
                  <ChefHatIcon data-icon="inline-start" />
                  {t("cook.button")}
                </Button>
              )}
              {canWrite && (
                <Button
                  variant="outline"
                  onClick={() => {
                    run(canEdit, () => {
                      setMadeIt((current) => ({ open: true, key: current.key + 1 }));
                    });
                  }}
                >
                  <CookingPotIcon data-icon="inline-start" />
                  {t("madeIt.button")}
                </Button>
              )}
              {canGrocery && (
                <Button
                  variant="outline"
                  onClick={() => {
                    run(canAddToGroceries, () => {
                      setGrocery((current) => ({ open: true, key: current.key + 1 }));
                    });
                  }}
                >
                  <ShoppingBasketIcon data-icon="inline-start" />
                  {groceryT("addRecipe")}
                </Button>
              )}
              {canWrite && (
                <Button
                  variant="outline"
                  aria-pressed={data.favorite}
                  onClick={() => {
                    run(canEdit, () => {
                      setFavorite.mutate({ id, favorite: !data.favorite });
                    });
                  }}
                >
                  <StarIcon
                    data-icon="inline-start"
                    className={cn(data.favorite && "fill-current text-member-sunflower-accent")}
                  />
                  {t("favorite")}
                </Button>
              )}
              {/* The editor is the app's alone; #253 shows the display a QR code to it. */}
              {surface === "app" && canEdit && (
                <Button
                  variant="outline"
                  onClick={() => {
                    navigate(screenPath(surface, "meals", "recipes", id, "edit"));
                  }}
                >
                  <PencilIcon data-icon="inline-start" />
                  {t("edit")}
                </Button>
              )}
              {canRemove && (
                <Button
                  variant="ghost"
                  className="text-member-coral-ink"
                  onClick={() => {
                    run(canDelete, () => {
                      setConfirming(true);
                    });
                  }}
                >
                  {t("delete")}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-7">
        <div className="flex max-w-105 min-w-0 flex-[1_1_18rem] flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-title">{t("ingredients")}</h3>
            <ServingsStepper value={servings} onChange={setServings} />
          </div>
          {data.ingredients.length === 0 ? (
            <p className="text-body text-text-muted">{t("noIngredients")}</p>
          ) : (
            <IngredientList
              ingredients={data.ingredients}
              factor={servings / data.servings}
              productNames={productNames}
            />
          )}
        </div>
        <div ref={logColumnRef} className="flex min-w-0 flex-[999_1_22rem] flex-col gap-3.5">
          <h3 className="text-title">{t("method")}</h3>
          {data.steps.length === 0 ? (
            <p className="text-body text-text-muted">{t("noSteps")}</p>
          ) : (
            <StepList steps={data.steps} />
          )}
          <RecipeNotes
            notes={data.notes}
            canWrite={canWrite}
            guard={(action) => {
              run(canEdit, action);
            }}
            onSave={async (notes) => {
              await updateRecipe.mutateAsync({ id, patch: { notes } });
            }}
          />
          {data.cooks.length > 0 && (
            <div className="mt-2 flex flex-col gap-1">
              <h3 className="text-title">{t("log.title")}</h3>
              <CookLog
                cooks={data.cooks}
                label={t("log.title")}
                formatDate={(cook) => formatDay(cook.date)}
                recordedBy={(cook) =>
                  members.data?.find((member) => member.id === cook.memberId)?.name ?? null
                }
                removeLabel={(cook) => t("log.remove", { date: formatDay(cook.date) })}
                onRemove={
                  canRemove
                    ? (cook) => {
                        run(canDelete, () => {
                          setRemoving(cook);
                          setRemoveOpen(true);
                        });
                      }
                    : undefined
                }
              />
            </div>
          )}
        </div>
      </div>
      <CookMode
        surface={surface}
        recipe={data}
        servings={servings}
        onServingsChange={setServings}
        open={cooking}
        onOpenChange={setCooking}
        portrait={portrait}
      />
      <ToGroceryDialog
        key={grocery.key}
        open={grocery.open}
        onOpenChange={(open) => {
          setGrocery((current) => ({ ...current, open }));
        }}
        title={groceryT("recipeTitle", { title: data.title })}
        source={{ kind: "recipe", recipeId: id, servings }}
        portions={[{ recipe: data, factor: servings / data.servings }]}
        onOpenList={(listId) => {
          navigate(screenPath(surface, "lists", listId));
        }}
      />
      <MadeItDialog
        key={madeIt.key}
        open={madeIt.open}
        onOpenChange={(open) => {
          setMadeIt((current) => ({ ...current, open }));
        }}
        title={data.title}
        today={today}
        onSave={async (date, note) => {
          await addCook.mutateAsync({ id, date, note });
        }}
      />
      <ConfirmDialog
        open={removeOpen}
        onOpenChange={setRemoveOpen}
        title={t("log.removeTitle")}
        description={t("log.removeDescription", {
          date: removing === null ? "" : formatDay(removing.date),
        })}
        confirmLabel={t("log.removeConfirm")}
        focusAfterConfirm={besideRemoved}
        onConfirm={async () => {
          if (removing === null) return;
          removedRef.current = { before: data.cooks.map((cook) => cook.id), id: removing.id };
          try {
            await removeCook.mutateAsync({ id, cookId: removing.id });
          } catch (error) {
            removedRef.current = null;
            throw error;
          }
        }}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("deleteTitle")}
        description={t("deleteDescription", { title: data.title })}
        confirmLabel={t("delete")}
        onConfirm={async () => {
          await deleteRecipe.mutateAsync({ id });
          // This page, and the dialog with it, goes before the box's heading is there to take the focus.
          requestBoxFocus();
          navigate(boxPath, { replace: true });
        }}
      />
    </section>
  );
}
