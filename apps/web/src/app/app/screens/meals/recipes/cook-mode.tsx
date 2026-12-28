// cook-mode.tsx: cook mode, a full-screen dialog for cooking a recipe at the counter: the method one step at a time
// beside a checklist of the ingredients, scaled, with the screen kept on and the place kept through a reload.
"use client";

import type { Recipe } from "@app/shared";
import { CheckIcon, XIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useReducer, useState } from "react";
import { Amount } from "@/components/amount";
import { IconButton } from "@/components/icon-button";
import { scaledIngredient, scaledLineName, sectionsOf } from "@/components/meals/ingredient-lines";
import { ServingsStepper } from "@/components/meals/servings-stepper";
import { QrCode } from "@/components/qr-code";
import { SegmentedControl } from "@/components/segmented-control";
import { StepViewer } from "@/components/step-viewer";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useKeepAwake } from "@/lib/keep-awake";
import type { Surface } from "@/lib/navigation";
import { useProductNames } from "@/lib/queries";
import { useFormatQuantity } from "@/lib/use-format-quantity";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { fullScreenDialogClass } from "@/lib/safe-area";
import { reportEvent, tookSince } from "@/lib/reports";
import { nowInstant } from "@app/shared";
import { COOK_START, cookReducer, fitCookState, readCookState, writeCookState } from "./cook-state";
import { useFormatMinutes } from "./minutes";
import { sourceTarget } from "./qr";

/** What cook mode shows of a recipe. */
export type CookRecipe = Pick<
  Recipe,
  | "id"
  | "title"
  | "servings"
  | "ingredients"
  | "steps"
  | "totalMinutes"
  | "sourceUrl"
  | "sourceHost"
>;

export interface CookModeProps {
  readonly surface: Surface;
  readonly recipe: CookRecipe;
  /** The servings cooked for, from the recipe page's address. */
  readonly servings: number;
  readonly onServingsChange: (servings: number) => void;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Whether a display stands in portrait, where the steps and the ingredients take turns; the app follows its window. */
  readonly portrait?: boolean;
}

/**
 * The tab's sessionStorage, or undefined where the browser refuses it: reading the property can throw.
 *
 * @returns The storage, if any.
 */
function tabStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/**
 * Cook mode: the recipe's title, total time, and servings over its ingredients as a checklist beside its steps (in
 * turn in portrait and on a phone), and a hint to swipe, or on a screen without touch to press the arrow keys, which
 * change step too. Done on the last step closes it and starts the next time over; closing it any other way keeps the
 * place.
 *
 * Side effects: while open, keeps the screen on and a display out of night mode (`useKeepAwake`), and keeps the step
 * and the ticks in the tab's sessionStorage.
 */
export function CookMode({ open, onOpenChange, ...body }: CookModeProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        // Clear of the phone's status bar, notch, and home indicator, which the app draws under (#1790).
        className={cn(fullScreenDialogClass(5), "gap-4")}
      >
        <CookBody
          {...body}
          onClose={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's content, mounted only while it's open, so the screen is kept on only then. */
function CookBody({
  surface,
  recipe,
  servings,
  onServingsChange,
  portrait = false,
  onClose,
}: Omit<CookModeProps, "open" | "onOpenChange"> & { readonly onClose: () => void }) {
  const t = useTranslations("app.recipes.cook");
  const recipes = useTranslations("app.recipes");
  const productNames = useProductNames();
  const locale = useLocale();
  const format = useFormatQuantity();
  const formatMinutes = useFormatMinutes();
  useKeepAwake();
  // How long it stayed open, reported as it closes (usage reports).
  const stepCount = recipe.steps.length;
  useEffect(() => {
    const opened = nowInstant();
    return () => {
      reportEvent({ name: "recipe.cooked", fields: { steps: stepCount, took: tookSince(opened) } });
    };
  }, [stepCount]);
  const wideWindow = useMediaQuery("(min-width: 64rem)");
  // A touch screen is told to swipe; a mouse and keyboard, which can't, to press the arrow keys.
  const touch = useMediaQuery("(pointer: coarse)");
  const hint = t(touch ? "hint" : "hintKeys");
  const sideBySide = surface === "display" ? !portrait : wideWindow;
  // A portrait display's step card is the screen's height: the step sits in its middle, larger (#483).
  const tall = surface === "display" && portrait;
  const [panel, setPanel] = useState<"steps" | "ingredients">("steps");
  const [kept, dispatch] = useReducer(cookReducer, recipe.id, (id) =>
    readCookState(id, tabStorage()),
  );
  // The recipe may have lost steps or ingredients since the place was kept, or while cooking: an edit arrives live.
  const state = fitCookState(kept, recipe.steps.length, recipe.ingredients.length);
  useEffect(() => {
    writeCookState(recipe.id, kept, tabStorage());
  }, [recipe.id, kept]);
  const factor = servings / recipe.servings;
  const source = surface === "display" ? sourceTarget(recipe.sourceUrl) : null;

  const checklist = (
    <section
      aria-label={t("ingredients")}
      className="flex min-h-0 flex-col gap-1 overflow-y-auto rounded-card bg-surface p-4"
    >
      <h3 className="px-2 pb-1 text-title">{t("ingredients")}</h3>
      {sectionsOf(recipe.ingredients.map((line, index) => ({ ...line, index }))).map(
        (group, at) => (
          <div key={`${group.section ?? ""}-${String(at)}`} className="flex flex-col">
            {group.section !== null && (
              <h4 className="px-2 pt-2 pb-1 text-caption font-extrabold tracking-wide text-text-muted uppercase">
                {group.section}
              </h4>
            )}
            <ul className="flex flex-col">
              {group.lines.map((line) => {
                const scaled = scaledIngredient(line, factor);
                const amount = format(scaled.qty, scaled.qtyMax, scaled.unit);
                const ticked = state.ticked.includes(line.index);
                return (
                  <li key={line.index}>
                    {/* Named by its line; struck through when ticked, so the fill isn't the only sign. */}
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={ticked}
                      data-slot="touch"
                      onClick={() => {
                        dispatch({ type: "tick", ingredient: line.index });
                      }}
                      className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-body focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-primary",
                          ticked && "bg-primary text-primary-foreground",
                        )}
                      >
                        {ticked && <CheckIcon className="size-4" strokeWidth={3.5} />}
                      </span>
                      {/* The amount in its own column, apart from the name, never run into it. */}
                      <span
                        className={cn(
                          "flex min-w-0 flex-1 items-baseline gap-3",
                          ticked && "text-text-muted line-through",
                        )}
                      >
                        <Amount text={amount} variant="column" className="min-w-18 shrink-0" />
                        <span className={cn("min-w-0", amount === "" && "pl-21")}>
                          {amount === "" ? (
                            line.text
                          ) : (
                            <>
                              {scaledLineName(line, factor, productNames, locale)}
                              {line.note !== null && (
                                <span className="text-text-muted">, {line.note}</span>
                              )}
                            </>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ),
      )}
      {source !== null && recipe.sourceHost !== null && (
        // The display can't open another site (DSP-5): the original recipe is a code a phone scans.
        <div className="flex flex-col gap-2 px-2 pt-4">
          <span className="text-caption text-text-muted">
            {recipes("from", { host: recipe.sourceHost })}
          </span>
          <QrCode
            value={source}
            label={recipes("qr.source", { host: recipe.sourceHost })}
            size={120}
          />
        </div>
      )}
    </section>
  );
  const method = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto rounded-card bg-surface p-6">
      {/* An auto margin rather than centring the column: a step taller than the card still scrolls from its top. */}
      <div className={cn(tall && "my-auto")}>
        <StepViewer
          large={tall}
          arrowKeys
          steps={recipe.steps}
          index={state.step}
          onIndexChange={(step) => {
            dispatch({ type: "go", step, steps: recipe.steps.length });
          }}
          finish={{
            label: t("done"),
            onFinish: () => {
              // Done: the next time starts from the first step with nothing ticked.
              writeCookState(recipe.id, COOK_START, tabStorage());
              onClose();
            },
          }}
        />
      </div>
    </div>
  );

  return (
    <>
      {/* On a phone the stepper takes a row of its own under the title, which would otherwise wrap in a narrow column
          beside it (#483); from `sm` up, all three share one row. */}
      <header className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        <IconButton label={t("close")} variant="outline" onClick={onClose}>
          <XIcon />
        </IconButton>
        <div className="flex min-w-0 flex-1 flex-col">
          <DialogTitle className="text-date font-extrabold">{recipe.title}</DialogTitle>
          {recipe.totalMinutes !== null && (
            <DialogDescription className="text-body font-semibold text-text-muted">
              {recipes("times.total", { time: formatMinutes(recipe.totalMinutes) })}
            </DialogDescription>
          )}
        </div>
        <div className="col-start-2 sm:col-start-auto">
          <ServingsStepper value={servings} onChange={onServingsChange} />
        </div>
      </header>
      {sideBySide ? (
        <div className="flex min-h-0 flex-1 gap-5">
          <div className="flex w-100 shrink-0 flex-col">{checklist}</div>
          {method}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <SegmentedControl
            label={t("show")}
            value={panel}
            onValueChange={setPanel}
            options={[
              { value: "steps", label: t("steps") },
              { value: "ingredients", label: t("ingredients") },
            ]}
          />
          {panel === "steps" ? method : checklist}
        </div>
      )}
      <p className="text-center text-caption text-text-muted">
        {/* The Screen Wake Lock API needs a secure context; without it, say only what does work. */}
        {"wakeLock" in navigator ? `${t("awake")} ${hint}` : hint}
      </p>
    </>
  );
}
