// suggestion-strip.tsx: the row of suggestions while someone types a new item, above the display's keyboard or under
// the app's quick-add field.

// Checked items whose names match, each a button that puts it back on the list, and matching products, each a button
// that adds it, so nothing known needs typing in full. Under the app's field the strip is that field's listbox, chosen
// from with the arrow keys (suggestion-choice.ts).
"use client";

import { PlusIcon, Undo2Icon } from "lucide-react";
import { useEffect, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { optionId, suggestionKey } from "./suggestion-choice";

/** What a suggestion does: put a checked item back, or add a product (LST-10). */
export type SuggestionKind = "back" | "product";

export interface SuggestionStripProps {
  /** The row's accessible name. */
  readonly label: string;
  /** The matching items and products, best first; the strip shows nothing without any. */
  readonly suggestions: readonly {
    readonly id: string;
    readonly text: string;
    readonly kind: SuggestionKind;
  }[];
  /** A suggestion's accessible name, such as "Put Milk back on the list" or "Add Oat milk". */
  readonly pickLabel: (text: string, kind: SuggestionKind) => string;
  readonly onPick: (id: string, kind: SuggestionKind) => void;
  readonly className?: string;
  /**
   * Makes the strip the listbox of a combobox field, as under the app's quick add: its element id, for the field's
   * `aria-controls`, and the suggestion the field's arrow keys have chosen, by `suggestionKey`, or null. Without it the
   * strip is a group of buttons, as above the display's keyboard.
   */
  readonly listbox?: { readonly id: string; readonly active: string | null };
}

/**
 * The strip: outline buttons in a named group that scrolls sideways. They never take the focus, so the field keeps it
 * and the keyboard stays up; the display surface makes each a 56 px target. As a field's listbox, each is an option
 * with an element id for the field's `aria-activedescendant`: the field keeps the focus there too, and the option
 * chosen is ringed as a focused control is and scrolled into view (WCAG 2.1.1, #1394).
 *
 * NOTE: the focus is kept by cancelling `mousedown`, not `pointerdown`, as the display keyboard's keys now do too.
 * Safari on iOS drops a tap's click once its `pointerdown` is cancelled, so the buttons did nothing on an iPhone
 * (#1198). A tap's `mousedown` comes just before its click, in Chromium too, and cancelling it moves no focus.
 */
export function SuggestionStrip({
  label,
  suggestions,
  pickLabel,
  onPick,
  className,
  listbox,
}: SuggestionStripProps) {
  const chosen = listbox?.active == null ? null : optionId(listbox.id, listbox.active);
  useEffect(() => {
    // The strip scrolls sideways; the option the arrow keys chose comes into view, as a focused button would.
    if (chosen !== null) {
      document.getElementById(chosen)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [chosen]);
  if (suggestions.length === 0) return null;
  return (
    <div
      role={listbox === undefined ? "group" : "listbox"}
      id={listbox?.id}
      aria-label={label}
      className={cn(
        "flex gap-2 overflow-x-auto border-t border-border bg-surface px-3 py-2",
        className,
      )}
    >
      {suggestions.map((suggestion) => (
        <Button
          key={suggestionKey(suggestion)}
          type="button"
          variant="outline"
          tabIndex={-1}
          {...(listbox === undefined
            ? {}
            : {
                role: "option",
                id: optionId(listbox.id, suggestionKey(suggestion)),
                "aria-selected": listbox.active === suggestionKey(suggestion),
              })}
          aria-label={pickLabel(suggestion.text, suggestion.kind)}
          className="shrink-0 aria-selected:border-ring aria-selected:ring-[3px] aria-selected:ring-ring/50"
          onMouseDown={(event: MouseEvent<HTMLButtonElement>) => {
            event.preventDefault();
          }}
          onClick={() => {
            onPick(suggestion.id, suggestion.kind);
          }}
        >
          {suggestion.kind === "back" ? (
            <Undo2Icon data-icon="inline-start" />
          ) : (
            <PlusIcon data-icon="inline-start" />
          )}
          {suggestion.text}
        </Button>
      ))}
    </div>
  );
}
