// meals.tsx: the Meals screen, shared with the display through `surface`.

// The household's week of meals, or by the path the recipe box (`meals/recipes`), a recipe (`meals/recipes/<id>`), and
// in the app the recipe editor, the template weeks (`meals/templates`), and the meal slots (`meals/slots`).
"use client";

import type { MealSlot, Temporal } from "@app/shared";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, ShoppingBasketIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { toDate } from "@/components/calendar/time-grid";
import { DialogPresence } from "@/components/dialog-presence";
import { LoadingDays, LoadingRows } from "@/components/loading-skeletons";
import { FloatingActionButton } from "@/components/floating-action-button";
import { IconButton } from "@/components/icon-button";
import { MealCard } from "@/components/meals/meal-card";
import { Button } from "@/components/ui/button";
import { PlanAheadControl } from "@/components/meals/plan-ahead-control";
import { ButtonGroup } from "@/components/ui/button-group";
import { useAddRequest } from "@/lib/add-request";
import { DATE_PARAM, parseDateParam, setDateParam, withDateParam } from "@/lib/date-param";
import { useOpenOnWeekToPlan, useWeekToPlan } from "@/lib/plan-ahead";
import { navigate, screenPath, type Surface } from "@/lib/navigation";
import { useMealWeekView, type MealEntryView } from "@/lib/offline-meals";
import {
  useHousehold,
  useMealSlots,
  useMealTemplates,
  useMembers,
  useRecipesById,
} from "@/lib/queries";
import { useMediaQuery } from "@/lib/use-media-query";
import { useSwipe } from "@/lib/use-swipe";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { MealEntryEditor, type MealEditDone } from "./entry-editor";
import {
  MEAL_FOCUS_ATTRIBUTE,
  addFocusKey,
  entryFocusKey,
  mealEditFocus,
  type MealEdit,
} from "./focus";
import { MealsTabs } from "./meals-tabs";
import { PlanMenu, SaveTemplateDialog } from "./plan-actions";
import { planMenuItems, type PlanMenuEntry } from "./plan-menu";
import { useApplyTemplate, useRepeatLastWeek, useSaveTemplate } from "./plan-writes";
import { RecipeBox } from "./recipes/recipe-box";
import { RecipeDetail } from "./recipes/recipe-detail";
import { RecipeEditor } from "./recipes/recipe-editor";
import { SlotsPage } from "./slots";
import { ToGroceryDialog } from "./to-grocery-dialog";
import { portionsOf } from "./to-grocery";
import { TemplatesPage } from "./templates";
import { AddRecipe } from "./recipes/recipe-import";
import { cellKey, dayName, mealCells, shownSlots, slotName, weekLayout, weekOf } from "./week";
import { AddMealCell, WeekAgenda, WeekGrid } from "./week-grid";

/** What the editor is open on: a meal, or a new one's day and slot. */
interface Editing {
  readonly entry: MealEntryView | null;
  readonly date: Temporal.PlainDate;
  readonly slotId: string;
  /** The meals in the meal's cell as the editor opened, in order, for the focus after a delete; none for a new one. */
  readonly cellEntryIds: readonly string[];
}

export interface MealsScreenProps {
  /** The app or the display; every path, `?date=` included, is built for it with `screenPath`. */
  readonly surface: Surface;
  /** Whether meals can be planned without a PIN (`activities.write`: admins and adults, or a display allowed to). */
  readonly canEdit: boolean;
  /**
   * The display's PIN prompt, which runs the action once someone unlocks it. In the app it is undefined, and the
   * write controls show only with `canEdit`.
   */
  readonly requestPin?: (action: () => void) => void;
  /**
   * Whether meals can be added to a grocery list without a PIN (`lists.write`: in the app anyone but the contributor,
   * on a display `editLists`); a display asks for a PIN otherwise.
   */
  readonly canAddToGroceries?: boolean;
  /** Whether a display stands in portrait, which lays the week out as rows; the app follows its window instead. */
  readonly portrait?: boolean;
  /** Whether recipes can be deleted without a PIN (`records.delete`); the same as `canEdit` unless given. */
  readonly canDelete?: boolean;
  /**
   * The path's segments under the screen: none for the week, `["recipes"]`, `["recipes", <id>]`, the editor's
   * `["recipes", "new"]` (also `["recipes", "new", "manual"]`) and `["recipes", <id>, "edit"]`, `["templates"]`, or
   * `["slots"]`.
   */
  readonly view?: readonly string[];
}

/**
 * The Meals screen: the week, the recipe box, a recipe, or its editor, by the path.
 *
 * Side effects: the week's editor queues meal writes (offline-writes-meals.ts); the recipe views make and change
 * recipes, set favourites, and delete them.
 */
export function MealsScreen({
  surface,
  canEdit,
  requestPin,
  canDelete,
  view = [],
  portrait = false,
  canAddToGroceries = false,
}: MealsScreenProps) {
  if (view[0] === "recipes") {
    const id = view[1];
    if (id === "new" || view[2] === "edit") {
      // The editor is the app's alone (a display shows #253's QR code to it), and for those who may change recipes.
      if (surface !== "app" || !canEdit) {
        return <SendBack path={screenPath(surface, "meals", "recipes")} />;
      }
      if (id !== "new") return <RecipeEditor id={id} />;
      // `new/manual` is the editor itself, starting from what a link import left; `new` offers the link first.
      return view[2] === "manual" ? <RecipeEditor id={undefined} prefill /> : <AddRecipe />;
    }
    return id === undefined ? (
      <RecipeBox surface={surface} canEdit={canEdit} requestPin={requestPin} />
    ) : (
      <RecipeDetail
        surface={surface}
        id={id}
        canEdit={canEdit}
        canDelete={canDelete ?? canEdit}
        canAddToGroceries={canAddToGroceries}
        requestPin={requestPin}
        portrait={portrait}
      />
    );
  }
  if (view[0] === "templates" || view[0] === "slots") {
    // The template weeks and the slots are the app's alone, and for those who may plan.
    if (surface !== "app" || !canEdit) return <SendBack path={screenPath(surface, "meals")} />;
    return view[0] === "slots" ? <SlotsPage /> : <TemplatesPage canDelete={canDelete ?? canEdit} />;
  }
  return (
    <MealWeek
      surface={surface}
      canEdit={canEdit}
      canAddToGroceries={canAddToGroceries}
      requestPin={requestPin}
      portrait={portrait}
    />
  );
}

/**
 * Sends a page's address loaded without the right to it (a child, or a display) back to where it belongs.
 *
 * Side effects: replaces the address.
 */
function SendBack({ path }: { readonly path: string }) {
  useEffect(() => {
    navigate(path, { replace: true });
  }, [path]);
  return null;
}

/**
 * The week of meals (SPEC Sections 8.8 and 8.11): the household's, in its own zone and week start, paged a week at a
 * time with Today or a swipe, as a table of days by slots on a wide screen or a landscape display and a list of days on
 * a phone or a portrait display (`weekLayout`); its day is in `?date=`. A "+" in an empty cell, Add meal, or a meal's card opens the editor; a display without the right asks for
 * a PIN first.
 *
 * Side effects: the editor queues meal writes (offline-writes-meals.ts) and, closing after one, moves the focus to the
 * meal's card, its cell's neighbour or "+", or the week's heading (focus.ts); the Plan menu repeats last week, saves
 * the week as a template, and applies one (online writes, plan-writes.ts).
 */
function MealWeek({
  surface,
  canEdit,
  canAddToGroceries = false,
  requestPin,
  portrait = false,
}: Omit<MealsScreenProps, "view" | "canDelete">) {
  const t = useTranslations("app.meals");
  const groceryT = useTranslations("app.meals.toGrocery");
  const kinds = useTranslations("meals.slots");
  const locale = useLocale();
  const household = useHousehold();
  const timeZone = household.data?.timezone ?? "UTC";
  const today = useNow(timeZone).toPlainDate();
  const search = useSearchParams();
  const anchor = parseDateParam(search.get(DATE_PARAM)) ?? today;
  const start = weekOf(anchor, household.data?.weekStart ?? 1);
  // Plan ahead (MEAL-9, #1918): the next week still to plan, and the device's choice to open on it.
  const thisWeek = weekOf(today, household.data?.weekStart ?? 1);
  const toPlan = useWeekToPlan(thisWeek, household.data !== undefined);
  const [openOnPlan, setOpenOnPlan] = useOpenOnWeekToPlan();
  const planAheadT = useTranslations("app.meals.planAhead");
  const week = useMealWeekView(start);
  const slots = useMealSlots();
  const members = useMembers();
  const wide = weekLayout(surface, portrait, useMediaQuery("(min-width: 64rem)")) === "grid";
  const [editing, setEditing] = useState<Editing | null>(null);
  const canWrite = canEdit || requestPin !== undefined;
  const planT = useTranslations("app.meals.plan");
  // The week leaves out hidden slots' meals (#244), so any meal in it is one a template would keep.
  const plan = planMenuItems(surface, canEdit, (week.entries?.length ?? 0) > 0);
  const templates = useMealTemplates(plan.length > 0);
  const repeat = useRepeatLastWeek();
  const saveTemplate = useSaveTemplate();
  const applyTemplate = useApplyTemplate();
  // The save dialog gets a new key each time it opens, so its name starts empty.
  const [saving, setSaving] = useState({ open: false, key: 0 });
  // Adding a day's or the week's meals to groceries (MEAL-4): which day (null for the week), and a key per opening.
  const [grocery, setGrocery] = useState<{
    readonly open: boolean;
    readonly key: number;
    readonly day: Temporal.PlainDate | null;
  } | null>(null);
  const canGrocery = canAddToGroceries || requestPin !== undefined;
  // Runs an action that changes meals, or asks for a PIN first when the display isn't allowed to (DSP-4).
  const guarded = (action: () => void) => {
    if (canEdit) action();
    else requestPin?.(action);
  };

  // Paging and Today replace the page's entry rather than adding one, as the calendar's do.
  const goTo = (day: Temporal.PlainDate | null) => {
    const query = new URLSearchParams(window.location.search);
    setDateParam(query, day, today);
    const text = query.toString();
    navigate(`${screenPath(surface, "meals")}${text === "" ? "" : `?${text}`}`, { replace: true });
  };

  // Opened with no ?date while the device's switch is on, Meals moves to the week to plan once it's known. Decided once
  // per visit: a link with ?date always wins, and This week pressed afterwards stays on this week. With no week known
  // (offline, nothing kept), it stays where it is.
  const landedRef = useRef(search.get(DATE_PARAM) !== null || !openOnPlan);
  useEffect(() => {
    if (landedRef.current || toPlan === null) return;
    landedRef.current = true;
    goTo(toPlan);
  });

  // A swipe pages by weeks, as the calendar's does: content moving left shows the next week.
  const swipe = useSwipe((direction) => {
    goTo(start.add({ days: direction === "left" ? 7 : -7 }));
  });
  const { days } = week;
  const range =
    days.length === 0
      ? ""
      : new Intl.DateTimeFormat(locale, {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone,
        }).formatRange(
          toDate(days[0] ?? start, timeZone),
          toDate(days[days.length - 1] ?? start, timeZone),
        );
  const memberById = new Map((members.data ?? []).map((member) => [member.id, member]));
  const shown = shownSlots(slots.data ?? []);
  const cells = mealCells(week.entries ?? []);
  const card = (entry: MealEntryView) => (
    <MealCard
      key={entry.id}
      focusKey={entryFocusKey(entry.id)}
      onSelect={
        canWrite
          ? () => {
              guarded(() => {
                setEditing({
                  entry,
                  date: entry.date,
                  slotId: entry.slotId,
                  cellEntryIds: (cells.get(cellKey(entry.date, entry.slotId)) ?? []).map(
                    (meal) => meal.id,
                  ),
                });
              });
            }
          : undefined
      }
      title={entry.recipe?.title ?? entry.freeText ?? ""}
      thumbUrl={entry.recipe === null ? undefined : (entry.recipe.photo?.thumbUrl ?? null)}
      deleted={entry.recipe?.deleted === true}
      pending={entry.pending === true}
      members={entry.memberIds.flatMap((id) => {
        const member = memberById.get(id);
        return member === undefined
          ? []
          : [
              {
                name: member.name,
                color: member.color,
                emoji: member.avatarEmoji,
                photoUrl: member.avatarUrl,
                buddy: member.buddyId ?? null,
              },
            ];
      })}
    />
  );
  const nameOf = (slot: MealSlot) => slotName(slot, (kind) => kinds(kind));
  // The meals to add: the week's, or one day's, their recipes read in full only while the dialog is open.
  const groceryEntries =
    grocery === null
      ? []
      : (week.entries ?? []).filter(
          (entry) => grocery.day === null || entry.date.equals(grocery.day),
        );
  const groceryRecipes = useRecipesById(
    [
      ...new Set(
        groceryEntries.flatMap((entry) =>
          entry.recipe === null || entry.recipe.deleted ? [] : [entry.recipe.id],
        ),
      ),
    ],
    grocery?.open ?? false,
  );
  const groceryPortions =
    groceryRecipes === undefined
      ? undefined
      : portionsOf(groceryEntries, groceryRecipes, new Set(shown.map((slot) => slot.id)));
  // Add to groceries beside a day's heading, for a day with a recipe to add.
  const dayAction = canGrocery
    ? (day: Temporal.PlainDate) =>
        (week.entries ?? []).some(
          (entry) => entry.date.equals(day) && entry.recipe !== null && !entry.recipe.deleted,
        ) ? (
          <IconButton
            size="sm"
            label={groceryT("addDay", { day: dayName(day, locale) })}
            onClick={() => {
              openGrocery(day);
            }}
          >
            <ShoppingBasketIcon />
          </IconButton>
        ) : null
    : undefined;
  const add = (date: Temporal.PlainDate, slotId: string) => {
    guarded(() => {
      setEditing({ entry: null, date, slotId, cellEntryIds: [] });
    });
  };
  // The week, searched for the card or "+" that takes the focus once the editor closes on a write, since the control
  // that opened it can have gone; the range's heading takes it when neither is on screen (#1396).
  const weekRef = useRef<HTMLElement>(null);
  const rangeRef = useRef<HTMLHeadingElement>(null);
  // Called as the editor closes, from its last render's props, while `editing` still names what it was open on.
  const focusAfterEdit = (done: MealEditDone): HTMLElement | null => {
    const edit: MealEdit =
      done.kind === "deleted" && editing !== null
        ? {
            kind: "deleted",
            entryId: done.entryId,
            cell: cellKey(editing.date, editing.slotId),
            cellEntryIds: editing.cellEntryIds,
          }
        : { kind: "saved", entryId: done.entryId };
    const targets = Array.from(
      weekRef.current?.querySelectorAll<HTMLElement>(`[${MEAL_FOCUS_ATTRIBUTE}]`) ?? [],
    );
    const keyOf = (target: HTMLElement) => target.getAttribute(MEAL_FOCUS_ATTRIBUTE) ?? "";
    const key = mealEditFocus(edit, new Set(targets.map(keyOf)));
    return (
      (key === null ? undefined : targets.find((target) => keyOf(target) === key)) ??
      rangeRef.current
    );
  };
  // The Plan menu's items act on the week on screen; a guarded one asks a display for a PIN first.
  const selectPlan = (entry: PlanMenuEntry, templateId?: string) => {
    const action = () => {
      if (entry.item === "repeat") {
        repeat.mutate(
          { week: start },
          {
            onSuccess: (result) => toast(planT("repeated", result)),
            onError: () => toast(planT("failed")),
          },
        );
      } else if (entry.item === "saveTemplate") {
        setSaving((current) => ({ open: true, key: current.key + 1 }));
      } else if (entry.item === "manageTemplates") {
        // The pages carry the week being planned, so their Week button leads back to it.
        navigate(withDateParam(screenPath(surface, "meals", "templates"), search));
      } else if (entry.item === "slots") {
        navigate(withDateParam(screenPath(surface, "meals", "slots"), search));
      } else if (templateId !== undefined) {
        const name = templates.data?.find((template) => template.id === templateId)?.name ?? "";
        applyTemplate.mutate(
          { id: templateId, week: start },
          {
            onSuccess: (result) => toast(planT("applied", { name, ...result })),
            onError: () => toast(planT("failed")),
          },
        );
      }
    };
    if (entry.guarded) guarded(action);
    else action();
  };
  // A display without editLists asks for a PIN before adding to the grocery list (MEM-1).
  const openGrocery = (day: Temporal.PlainDate | null) => {
    const open = () => {
      setGrocery((current) => ({ open: true, key: (current?.key ?? 0) + 1, day }));
    };
    if (canAddToGroceries) open();
    else requestPin?.(open);
  };
  // Add meal starts on today when the week holds it, else its first day, and in dinner when that slot shows.
  const addMeal = () => {
    const slot = shown.find((candidate) => candidate.kind === "dinner") ?? shown[0];
    if (slot !== undefined) add(days.some((day) => day.equals(today)) ? today : start, slot.id);
  };
  // Home's quick add asks for a meal once the slots and the household have loaded: today and the week start are the
  // household's, and a draft made before them would open on a UTC or Monday-based day the late data never corrects.
  useAddRequest(addMeal, shown.length > 0 && household.data !== undefined);
  const emptyCell = (day: Temporal.PlainDate, slot: MealSlot) => (
    <AddMealCell
      label={t("addTo", { slot: nameOf(slot), day: dayName(day, locale) })}
      focusKey={addFocusKey(cellKey(day, slot.id))}
      onClick={() => {
        add(day, slot.id);
      }}
    />
  );

  return (
    <section ref={weekRef} aria-label={t("title")} className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {surface === "app" && <h1 className="text-title">{t("title")}</h1>}
        <MealsTabs surface={surface} active="week" />
        <ButtonGroup>
          <IconButton
            variant="outline"
            className="bg-surface"
            label={t("previous")}
            onClick={() => {
              goTo(start.subtract({ days: 7 }));
            }}
          >
            <ChevronLeftIcon />
          </IconButton>
          <Button
            variant="outline"
            className="bg-surface font-semibold"
            onClick={() => {
              goTo(null);
            }}
          >
            {t("thisWeek")}
          </Button>
          <IconButton
            variant="outline"
            className="bg-surface"
            label={t("next")}
            onClick={() => {
              goTo(start.add({ days: 7 }));
            }}
          >
            <ChevronRightIcon />
          </IconButton>
        </ButtonGroup>
        <h2
          ref={rangeRef}
          tabIndex={-1}
          className="rounded-sm text-base font-bold text-text-muted tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {range}
        </h2>
        <div className="ml-auto flex items-center gap-2">
          <PlanAheadControl
            words={{
              planAhead: planAheadT("button"),
              options: planAheadT("options"),
              openOnIt: planAheadT("openOnIt"),
            }}
            available={toPlan !== null}
            onPlanAhead={() => {
              if (toPlan !== null) goTo(toPlan);
            }}
            openOnIt={openOnPlan}
            onOpenOnItChange={setOpenOnPlan}
          />
          <PlanMenu
            entries={plan}
            templates={templates.data}
            onSelect={selectPlan}
            pending={repeat.isPending || applyTemplate.isPending}
          />
          {canGrocery && (
            <Button
              variant="outline"
              className="bg-surface font-semibold"
              onClick={() => {
                openGrocery(null);
              }}
            >
              <ShoppingBasketIcon data-icon="inline-start" />
              {groceryT("addWeek")}
            </Button>
          )}
          {canWrite && wide && (
            <Button className="font-semibold" onClick={addMeal}>
              <PlusIcon data-icon="inline-start" />
              {t("addMeal")}
            </Button>
          )}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col touch-pan-y" {...swipe}>
        {week.entries === undefined || slots.data === undefined ? (
          !week.unavailableOffline && week.isPending ? (
            // The week as it will stand: days by mealtimes in a grid, or a row per day.
            wide ? (
              <LoadingDays label={t("loading")} rows={3} />
            ) : (
              <LoadingRows label={t("loading")} rows={7} />
            )
          ) : (
            <p role="status" className="text-body text-text-muted">
              {week.unavailableOffline ? t("offlineWeek") : t("unavailable")}
            </p>
          )
        ) : wide ? (
          // A week wider than the screen scrolls here, so the region takes the focus for keyboard scrolling (WCAG 2.1.1).
          <div
            role="region"
            aria-label={t("weekLabel", { range })}
            tabIndex={0}
            className="min-h-0 flex-1 overflow-auto rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <WeekGrid
              label={t("weekLabel", { range })}
              days={days}
              today={today}
              slots={shown}
              cells={cells}
              locale={locale}
              timeZone={timeZone}
              slotName={nameOf}
              card={card}
              dayAction={dayAction}
              empty={canWrite ? emptyCell : undefined}
            />
          </div>
        ) : (
          // Room under the last day for the floating Add meal, which would otherwise cover its last card: 4.5rem up on
          // a phone, and 8rem on a portrait display, where it stands above the tab bar and the page itself scrolls.
          <div className={cn(canWrite && (surface === "display" ? "pb-36" : "pb-20"))}>
            <WeekAgenda
              emptyLabel={t("nothingPlanned")}
              days={days}
              today={today}
              slots={shown}
              cells={cells}
              locale={locale}
              timeZone={timeZone}
              slotName={nameOf}
              card={card}
              dayAction={dayAction}
            />
          </div>
        )}
      </div>
      {canWrite && !wide && (
        <FloatingActionButton
          label={t("addMeal")}
          // The display's sits above its bottom tab bar when it stands in portrait.
          className={surface === "display" ? "portrait:bottom-18" : undefined}
          onClick={addMeal}
        >
          <PlusIcon />
        </FloatingActionButton>
      )}
      {grocery !== null && (
        <ToGroceryDialog
          key={grocery.key}
          open={grocery.open}
          onOpenChange={(open) => {
            setGrocery((current) => (current === null ? null : { ...current, open }));
          }}
          title={
            grocery.day === null
              ? groceryT("weekTitle")
              : groceryT("dayTitle", { day: dayName(grocery.day, locale) })
          }
          source={
            grocery.day === null
              ? { kind: "week", week: start }
              : { kind: "day", date: grocery.day }
          }
          portions={groceryPortions}
          onOpenList={(listId) => {
            navigate(screenPath(surface, "lists", listId));
          }}
        />
      )}
      {plan.length > 0 && (
        <SaveTemplateDialog
          key={saving.key}
          open={saving.open}
          onOpenChange={(open) => {
            setSaving((current) => ({ ...current, open }));
          }}
          onSave={async (name) => {
            await saveTemplate.mutateAsync({ name, week: start });
            toast(planT("saved", { name }));
          }}
        />
      )}
      <DialogPresence>
        {editing !== null && (
          <MealEntryEditor
            entry={editing.entry}
            date={editing.date}
            slotId={editing.slotId}
            days={days}
            slots={shown}
            slotName={nameOf}
            locale={locale}
            timeZone={timeZone}
            // AI meal ideas are the app's alone, never a display's (docs/decisions/825-m8-permissions.md).
            ideas={surface === "app"}
            focusAfter={focusAfterEdit}
            onClose={() => {
              setEditing(null);
            }}
          />
        )}
      </DialogPresence>
    </section>
  );
}
