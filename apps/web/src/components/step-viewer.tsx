// step-viewer.tsx: one step of a sequence at a time, large, with Previous and Next, a swipe, and optionally the arrow
// keys: a recipe's method in cook mode.
"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { FocusableButton } from "@/components/focusable-button";
import { ARROW_KEY_OWNERS, arrowStep } from "@/lib/step-keys";
import { useSwipe } from "@/lib/use-swipe";
import { cn } from "@/lib/utils";

export interface StepViewerProps {
  /** The steps, each with the section it belongs to, if any. */
  readonly steps: readonly { readonly text: string; readonly section?: string | null }[];
  /** The step on screen, from 0. */
  readonly index: number;
  /** Shows another step; the caller keeps the place. */
  readonly onIndexChange: (index: number) => void;
  /** What the last step's main button does instead of Next ("Done"); without it, Next is just unavailable there. */
  readonly finish?: { readonly label: string; readonly onFinish: () => void };
  /** The step in the wordmark's size rather than the date's: for a tall screen, read from across a kitchen (#483). */
  readonly large?: boolean;
  /**
   * Whether the left and right arrow keys anywhere on the page step back and on, for a viewer that has the screen to
   * itself (cook mode); off by default, since a page with other content keeps its arrow keys.
   */
  readonly arrowKeys?: boolean;
}

/**
 * The step in the date size (or larger) under its section's pill and its place ("Step 3 of 9", announced as it
 * changes), dots for the steps done and to come, and Previous and Next step (twice as wide, the main action) in
 * shadcn's large size, which the display raises to 56 px. A swipe moves on or back, and with `arrowKeys` so do the
 * arrow keys. Previous and Next stay focusable at either end, so stepping there by keyboard keeps the focus on them; the
 * finish button is the same kind of button as Next, so React keeps Next's element for it and the focus stays there too.
 *
 * Side effects: with `arrowKeys`, listens for keys on the document while mounted.
 */
export function StepViewer({
  steps,
  index,
  onIndexChange,
  finish,
  large = false,
  arrowKeys = false,
}: StepViewerProps) {
  const t = useTranslations("common.stepViewer");
  const go = (next: number) => {
    if (next >= 0 && next < steps.length) onIndexChange(next);
  };
  // On the document rather than the section, so the keys work wherever the focus is, a checklist's box included; a key
  // a control has already used (a toggle group moving between its items) or keeps for itself is left to it.
  useEffect(() => {
    if (!arrowKeys) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const next = arrowStep(event.key, index, steps.length);
      const modified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
      const owned =
        event.target instanceof Element && event.target.closest(ARROW_KEY_OWNERS) !== null;
      if (next === null || event.defaultPrevented || modified || owned) return;
      event.preventDefault();
      onIndexChange(next);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [arrowKeys, index, steps.length, onIndexChange]);
  const swipe = useSwipe((direction) => {
    go(direction === "left" ? index + 1 : index - 1);
  });
  const step = steps[index];
  if (step === undefined) return null;
  const last = index === steps.length - 1;
  return (
    <section aria-label={t("label")} className="flex touch-pan-y flex-col gap-4" {...swipe}>
      <div className="flex flex-wrap items-center gap-3">
        {step.section !== undefined && step.section !== null && (
          <span className="rounded-pill bg-surface-muted px-3 py-1 text-caption font-extrabold tracking-wide text-text-muted uppercase">
            {step.section}
          </span>
        )}
        <p aria-live="polite" className="text-caption font-bold text-text-muted tabular-nums">
          {t("place", { step: index + 1, total: steps.length })}
        </p>
      </div>
      <p className={cn("leading-snug font-bold", large ? "text-wordmark" : "text-date")}>
        {step.text}
      </p>
      <div aria-hidden className="flex flex-wrap gap-2">
        {steps.map((_, at) => (
          <span
            // eslint-disable-next-line @eslint-react/no-array-index-key -- a dot per step, by its place
            key={at}
            className={cn(
              "h-2 rounded-pill",
              at === index ? "w-9 bg-primary" : "w-4",
              at < index && "bg-primary/40",
              at > index && "bg-surface-muted",
            )}
          />
        ))}
      </div>
      <div className="flex gap-3">
        <FocusableButton
          variant="outline"
          size="lg"
          className="flex-1"
          disabled={index === 0}
          onClick={() => {
            go(index - 1);
          }}
        >
          <ChevronLeftIcon data-icon="inline-start" />
          {t("previous")}
        </FocusableButton>
        {last && finish !== undefined ? (
          <FocusableButton size="lg" className="flex-2" onClick={finish.onFinish}>
            {finish.label}
          </FocusableButton>
        ) : (
          <FocusableButton
            size="lg"
            className="flex-2"
            disabled={last}
            onClick={() => {
              go(index + 1);
            }}
          >
            {t("next")}
            <ChevronRightIcon data-icon="inline-end" />
          </FocusableButton>
        )}
      </div>
    </section>
  );
}
