// entry-editor.tsx: adding or changing a meal in a dialog over the Meals week: a recipe from the box or free text (with
// a few presets), its day and slot, leftovers after it, notes, and who it's for, and deleting it after a confirmation.

// Saves and deletes are queued writes, so a meal can be planned offline.
"use client";

import type { MealSlot, Temporal } from "@app/shared";
import { SparklesIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { toDate } from "@/components/calendar/time-grid";
import { Chip } from "@/components/chip";
import { MemberPicker } from "@/components/member-picker";
import { OrderedSelectField } from "@/components/ordered-select-field";
import { SegmentedControl } from "@/components/segmented-control";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel, FieldTitle } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import type { MealEntryView } from "@/lib/offline-meals";
import { useMealWrites } from "@/lib/offline-writes-meals";
import { notHadLately } from "@/lib/meal-suggestions";
import { useAiStatus, useHousehold, useMembers, useRecipes } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { reportEvent } from "@/lib/reports";
import { useMealIdeas } from "./ideas-writes";
import { ConfirmDialog, FormDialog } from "../family/dialogs";
import {
  checkDraft,
  createOf,
  deletedRecipeTitle,
  draftOf,
  LEFTOVER_DAYS,
  leftoverCreates,
  leftoversText,
  newDraft,
  patchOf,
  type MealDraft,
  type MealDraftError,
} from "./entry-draft";

/** The free-text presets offered under the field, by message key (SPEC MEAL-2's examples first). */
const PRESETS = ["leftovers", "pizzaNight", "eatingOut"] as const;

/** What the editor's last write did: a meal saved (added or changed) or deleted, by its id. */
export interface MealEditDone {
  readonly kind: "saved" | "deleted";
  readonly entryId: string;
}

export interface MealEntryEditorProps {
  /** The meal being changed, or null for a new one. */
  readonly entry: MealEntryView | null;
  /** A new meal's day and slot: the cell pressed, or the screen's choice for Add meal. */
  readonly date: Temporal.PlainDate;
  readonly slotId: string;
  /** The week's days, which the day select offers. */
  readonly days: readonly Temporal.PlainDate[];
  /** The visible slots, which the slot select offers; hidden ones take no new meals. */
  readonly slots: readonly MealSlot[];
  readonly slotName: (slot: MealSlot) => string;
  readonly locale: string;
  readonly timeZone: string;
  /** Whether to offer AI meal ideas, while AI is on: the app's, never a display's. */
  readonly ideas?: boolean;
  /**
   * Where the focus goes as the editor closes after a save or a delete, which can take away the control that opened it
   * (an empty cell's "+", a card moved or deleted); without it, or for null, the focus goes back to that control, as it
   * always does after Cancel.
   */
  readonly focusAfter?: (done: MealEditDone) => HTMLElement | null;
  /** Called when the dialog closes, saved or not. */
  readonly onClose: () => void;
}

/**
 * The meal editor, open while mounted.
 *
 * Side effects: queues a meal create, update (only the fields that changed), or delete (offline-writes-meals.ts); a
 * new meal's create is followed by one for each day chosen for its leftovers.
 */
export function MealEntryEditor({
  entry,
  date,
  slotId,
  days,
  slots,
  slotName,
  locale,
  timeZone,
  ideas = false,
  focusAfter,
  onClose,
}: MealEntryEditorProps) {
  const t = useTranslations("app.meals.editor");
  const id = useId();
  const recipes = useRecipes();
  const members = useMembers();
  const writes = useMealWrites();
  const box = recipes.data ?? [];
  const household = useHousehold();
  const aiOn = useAiStatus(ideas).data?.enabled === true;
  // Favourites not had lately, offered above the box while nothing is searched for (MEAL-7).
  const suggestions = notHadLately(
    box,
    useNow(timeZone).toPlainDate(),
    household.data?.settings.mealSuggestionWeeks ?? 3,
    locale,
  );
  const [draft, setDraft] = useState<MealDraft>(() =>
    entry === null ? newDraft(date, slotId, box.length > 0 ? "recipe" : "text") : draftOf(entry),
  );
  const [error, setError] = useState<MealDraftError | null>(null);
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(false);
  // A new meal's leftovers, as days after its day (1 for the next), so they follow it when its day changes (#1667).
  const [leftovers, setLeftovers] = useState<ReadonlySet<number>>(() => new Set());
  // What the last write did, noted once it succeeded, for the dialogs' final focus.
  const doneRef = useRef<MealEditDone | null>(null);
  const focusAfterWrite = () =>
    doneRef.current === null ? null : (focusAfter?.(doneRef.current) ?? null);
  const set = (fields: Partial<MealDraft>) => {
    setDraft({ ...draft, ...fields });
    setError(null);
  };

  const title = (recipeId: string | null) =>
    box.find((recipe) => recipe.id === recipeId)?.title ?? entry?.recipe?.title ?? "";
  // The name the queue shows if the server refuses the write.
  const label =
    draft.kind === "recipe" ? title(draft.recipeId) : draft.freeText.trim() || t("aMeal");
  const dayText = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone,
  });
  const shortDay = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", timeZone });
  // A deleted recipe isn't in the box, so none of its choices is marked while the meal still points at it.
  const deletedTitle = deletedRecipeTitle(entry, draft);
  const needle = query.trim().toLocaleLowerCase(locale);
  const shown = box
    .filter((recipe) => recipe.title.toLocaleLowerCase(locale).includes(needle))
    // Favourites first, then by title, as the recipe box lists them.
    .sort(
      (a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title, locale),
    );

  return (
    <>
      <FormDialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={entry === null ? t("addTitle") : t("editTitle")}
        description={t("description")}
        submitLabel={entry === null ? t("add") : t("save")}
        validate={() => {
          const problem = checkDraft(draft);
          setError(problem);
          return problem === null;
        }}
        focusAfterSubmit={focusAfterWrite}
        onSubmit={async () => {
          if (entry === null) {
            const entryId = await writes.addEntry(createOf(draft), label);
            // Its leftovers, queued after it in the one queue, so they replay after it, and only once it's taken.
            const words = leftoversText((meal) => t("leftoversText", { meal }), label);
            const extra = leftoverCreates(draft, leftovers, words);
            await Promise.all(extra.map((body) => writes.addEntry(body, words)));
            reportEvent({
              name: "meal.planned",
              fields: {
                kind: draft.kind === "recipe" ? "recipe" : "text",
                leftovers: extra.length,
              },
            });
            doneRef.current = { kind: "saved", entryId };
            return;
          }
          const patch = patchOf(entry, draft);
          if (patch !== null) await writes.updateEntry(entry.id, patch, label);
          doneRef.current = { kind: "saved", entryId: entry.id };
        }}
      >
        <SegmentedControl
          label={t("kind")}
          value={draft.kind}
          onValueChange={(kind) => {
            set({ kind });
          }}
          options={[
            { value: "recipe", label: t("recipe") },
            { value: "text", label: t("freeText") },
          ]}
        />
        {draft.kind === "recipe" ? (
          <div className="flex flex-col gap-2">
            {deletedTitle !== null && (
              <p className="text-body text-text-muted">
                {t("recipeDeleted", { title: deletedTitle })}
              </p>
            )}
            {box.length === 0 ? (
              <p className="text-body text-text-muted">{t("noRecipes")}</p>
            ) : (
              <>
                {query === "" && suggestions.length > 0 && (
                  <div role="group" aria-label={t("notHadLately")} className="flex flex-col gap-1">
                    <span className="text-caption font-semibold text-text-muted">
                      {t("notHadLately")}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {suggestions.map((recipe) => (
                        <Button
                          key={recipe.id}
                          type="button"
                          size="sm"
                          variant={draft.recipeId === recipe.id ? "default" : "outline"}
                          aria-pressed={draft.recipeId === recipe.id}
                          onClick={() => {
                            set({ recipeId: recipe.id });
                          }}
                        >
                          {recipe.title}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                <TextField
                  label={t("findRecipe")}
                  type="search"
                  value={query}
                  autoComplete="off"
                  onChange={(event) => {
                    setQuery(event.target.value);
                  }}
                />
                <RadioGroup
                  aria-label={t("recipe")}
                  value={draft.recipeId ?? ""}
                  onValueChange={(recipeId: string) => {
                    set({ recipeId });
                  }}
                  className="max-h-56 overflow-y-auto rounded-xl bg-surface-muted p-2"
                >
                  {shown.map((recipe) => (
                    <FieldLabel key={recipe.id} htmlFor={`${id}-${recipe.id}`} data-slot="touch">
                      <Field orientation="horizontal">
                        <RadioGroupItem value={recipe.id} id={`${id}-${recipe.id}`} />
                        <FieldTitle>{recipe.title}</FieldTitle>
                      </Field>
                    </FieldLabel>
                  ))}
                  {shown.length === 0 && (
                    <p className="p-2 text-caption text-text-muted">{t("noMatch")}</p>
                  )}
                </RadioGroup>
              </>
            )}
            {error === "recipe" && (
              <p role="alert" className="text-body text-member-coral-ink">
                {t("errors.recipe")}
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <TextField
              label={t("whatMeal")}
              value={draft.freeText}
              maxLength={120}
              autoComplete="off"
              error={error === "freeText" ? t("errors.freeText") : undefined}
              onChange={(event) => {
                set({ freeText: event.target.value });
              }}
            />
            {ideas && aiOn && (
              <MealIdeas
                onPick={(freeText) => {
                  set({ freeText });
                }}
              />
            )}
            <div role="group" aria-label={t("presets")} className="flex flex-wrap gap-2">
              {PRESETS.map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-pill bg-surface"
                  onClick={() => {
                    set({ freeText: t(`presetText.${preset}`) });
                  }}
                >
                  {t(`presetText.${preset}`)}
                </Button>
              ))}
            </div>
          </div>
        )}
        {/* Lists drawn in order: a native select low in the dialog opens above itself on iOS, which lists it bottom-up,
            Sunday first (#1666). */}
        <div className="grid grid-cols-2 gap-2">
          <OrderedSelectField
            label={t("day")}
            value={draft.date.toString()}
            onValueChange={(value) => {
              set({ date: days.find((day) => day.toString() === value) ?? draft.date });
            }}
            options={days.map((day) => ({
              value: day.toString(),
              label: dayText.format(toDate(day, timeZone)),
            }))}
          />
          <OrderedSelectField
            label={t("slot")}
            value={draft.slotId}
            onValueChange={(value) => {
              set({ slotId: value });
            }}
            options={slots.map((slot) => ({ value: slot.id, label: slotName(slot) }))}
          />
        </div>
        {/* Only while adding: leftovers are meals of their own, not linked to this one, so a meal already planned has
            none to show. */}
        {entry === null && (
          <div
            role="group"
            aria-labelledby={`${id}-leftovers`}
            aria-describedby={`${id}-leftovers-hint`}
            className="flex flex-col gap-2"
          >
            <span id={`${id}-leftovers`} className="text-sm font-semibold">
              {t("leftoversOn")}
            </span>
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: LEFTOVER_DAYS }, (_, index) => index + 1).map((offset) => (
                <Chip
                  key={offset}
                  pressed={leftovers.has(offset)}
                  onPressedChange={(pressed) => {
                    const next = new Set(leftovers);
                    if (pressed) next.add(offset);
                    else next.delete(offset);
                    setLeftovers(next);
                  }}
                >
                  {shortDay.format(toDate(draft.date.add({ days: offset }), timeZone))}
                </Chip>
              ))}
            </div>
            <p id={`${id}-leftovers-hint`} className="text-caption text-text-muted">
              {t("leftoversHint")}
            </p>
          </div>
        )}
        <div className="flex flex-col gap-2">
          {/* The picker names its group for screen readers; this says it on screen, as the list editor's icons do. */}
          <span aria-hidden className="text-sm font-semibold">
            {t("members")}
          </span>
          <MemberPicker
            label={t("members")}
            members={members.data ?? []}
            selected={draft.memberIds}
            onChange={(memberIds) => {
              set({ memberIds });
            }}
          />
        </div>
        <Field>
          <FieldLabel htmlFor={`${id}-notes`}>{t("notes")}</FieldLabel>
          <Textarea
            id={`${id}-notes`}
            value={draft.notes}
            maxLength={500}
            onChange={(event) => {
              set({ notes: event.target.value });
            }}
          />
        </Field>
        {entry !== null && (
          <Button
            type="button"
            variant="ghost"
            className="self-start text-member-coral-ink"
            onClick={() => {
              setConfirming(true);
            }}
          >
            {t("delete")}
          </Button>
        )}
      </FormDialog>
      {entry !== null && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t("deleteTitle")}
          description={t("deleteDescription", {
            meal: label,
            day: dayText.format(toDate(entry.date, timeZone)),
          })}
          confirmLabel={t("deleteConfirm")}
          focusAfterConfirm={focusAfterWrite}
          onConfirm={async () => {
            await writes.deleteEntry(entry.id, label);
            doneRef.current = { kind: "deleted", entryId: entry.id };
            // The form leaves with the question. Its opener has left with the meal, so it's the question's final focus
            // that holds: FormDialog leaves the focus alone once it's outside the form.
            onClose();
          }}
        />
      )}
    </>
  );
}

/**
 * AI meal ideas (MEAL-7, AI-5): asked for on a press, as each request goes to the household's AI provider, then shown as
 * choices that fill in the meal's text.
 *
 * @param props - What a choice does.
 * @param props.onPick - Takes the idea's name as the meal.
 */
function MealIdeas({ onPick }: { readonly onPick: (title: string) => void }) {
  const t = useTranslations("app.meals.editor");
  const ask = useMealIdeas();
  return (
    <div role="group" aria-label={t("ideas")} className="flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={ask.isPending}
        onClick={() => {
          ask.mutate({});
        }}
      >
        <SparklesIcon />
        {ask.isPending ? t("asking") : t("askIdeas")}
      </Button>
      {ask.isError && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {t("ideasFailed")}
        </p>
      )}
      {ask.data?.ideas.map((idea) => (
        <Button
          key={idea.title}
          type="button"
          variant="ghost"
          className="h-auto flex-col items-start gap-0 py-2 text-left whitespace-normal"
          onClick={() => {
            onPick(idea.title);
          }}
        >
          <span className="font-semibold">{idea.title}</span>
          <span className="text-caption text-text-muted">{idea.note}</span>
        </Button>
      ))}
    </div>
  );
}
