// quick-add-row.tsx: the "Add item" field and button at the top of a list (SPEC Section 8.7). It hands over the line
// as typed, clears at once, and keeps the focus, so a run of items goes in one after another.

// A phone's keyboard shows Done for the field, which adds the line as + does; Done with nothing typed puts the
// keyboard away (#1653).

// Where the browser recognises speech on the device, a mic button speaks the line into the field too (LST-4).
"use client";

import { MicIcon, MicOffIcon, PlusIcon } from "lucide-react";
import { useLocale } from "next-intl";
import { useRef, useState, type KeyboardEvent } from "react";
import { IconButton } from "@/components/icon-button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useVoiceEntry } from "@/lib/voice-entry";

export interface QuickAddRowProps {
  /** The field's id, so a quick-add button elsewhere can focus it. */
  readonly inputId: string;
  /** The field's accessible name, such as "Add an item to Grocery". */
  readonly label: string;
  readonly placeholder: string;
  /** The button's accessible name. */
  readonly addLabel: string;
  /** Called with the trimmed line, never a blank one, and whether the mic filled it (for usage reports). */
  readonly onAdd: (line: string, via: "typed" | "voice") => void;
  readonly disabled?: boolean;
  readonly className?: string;
  /** Leaves + in the muted fill until something is typed, for a row that isn't its card's main thing (Home, #2052). */
  readonly quiet?: boolean;
  /** The line, for a screen that reads or clears it (the display's suggestions); the row keeps its own without. */
  readonly value?: string;
  readonly onValueChange?: (line: string) => void;
  /** Called when the field gets or loses the focus. */
  readonly onFocusChange?: (focused: boolean) => void;
  /**
   * The mic button's names, idle and while listening; without them there's no mic. It shows only where the browser
   * recognises the household's language on the device (`useVoiceEntry`).
   */
  readonly voice?: { readonly label: string; readonly listeningLabel: string };
  /**
   * Makes the field a combobox over the suggestions shown under it, as the app's strip is (LST-4): whether they show,
   * the strip's element id, the element id of the suggestion its arrow keys have chosen, and the handler for those
   * keys, which runs before Enter adds the line and cancels it to pick a suggestion instead.
   */
  readonly combobox?: {
    readonly expanded: boolean;
    readonly listboxId: string;
    readonly activeOptionId: string | null;
    readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  };
}

/**
 * A form with a pill field, the mic where it's offered, and an accent + button; Enter, the keyboard's Done on a phone,
 * adds too. As a combobox, the field names its listbox only while it shows, so it never points at an element that
 * isn't there.
 */
export function QuickAddRow({
  inputId,
  label,
  placeholder,
  addLabel,
  onAdd,
  disabled,
  className,
  quiet = false,
  value,
  onValueChange,
  onFocusChange,
  voice,
  combobox,
}: QuickAddRowProps) {
  const [own, setOwn] = useState("");
  const line = value ?? own;
  const speech = useVoiceEntry(useLocale(), voice !== undefined && disabled !== true);
  const setLine = (next: string) => {
    if (onValueChange === undefined) setOwn(next);
    else onValueChange(next);
  };
  const inputRef = useRef<HTMLInputElement>(null);
  // Whether the mic filled the field since the last add.
  const heardRef = useRef(false);
  return (
    <form
      className={cn("flex gap-1.5", className)}
      onSubmit={(event) => {
        event.preventDefault();
        const typed = line.trim();
        if (typed === "") {
          // Done with nothing to add: on a touch screen the field lets go, so the keyboard goes away, as Done promises.
          // The iOS app hides WebKit's ^ v Done strip, so nothing else on the keyboard closes it. With a mouse and a
          // keyboard the focus stays put, so a keyboard user's place isn't lost.
          if (window.matchMedia("(pointer: coarse)").matches) inputRef.current?.blur();
          return;
        }
        onAdd(typed, heardRef.current ? "voice" : "typed");
        heardRef.current = false;
        setLine("");
        // The button takes the focus when it is pressed; the next item goes into the field.
        inputRef.current?.focus();
      }}
    >
      <Input
        ref={inputRef}
        id={inputId}
        aria-label={label}
        placeholder={placeholder}
        value={line}
        autoComplete="off"
        enterKeyHint="done"
        disabled={disabled}
        {...(combobox === undefined
          ? {}
          : {
              role: "combobox",
              "aria-autocomplete": "list" as const,
              "aria-expanded": combobox.expanded,
              "aria-controls": combobox.expanded ? combobox.listboxId : undefined,
              "aria-activedescendant": combobox.expanded
                ? (combobox.activeOptionId ?? undefined)
                : undefined,
              onKeyDown: combobox.onKeyDown,
            })}
        className="bg-surface-muted"
        onChange={(event) => {
          setLine(event.target.value);
        }}
        onFocus={() => {
          onFocusChange?.(true);
        }}
        onBlur={() => {
          onFocusChange?.(false);
        }}
      />
      {voice !== undefined && speech.available && (
        <IconButton
          type="button"
          variant="outline"
          label={speech.listening ? voice.listeningLabel : voice.label}
          aria-pressed={speech.listening}
          onClick={() => {
            // The words go into the field, after what's typed; Add still adds them, so a mishearing can be fixed first.
            speech.toggle((text) => {
              const typed = (inputRef.current?.value ?? line).trim();
              setLine(typed === "" ? text : `${typed} ${text}`);
              heardRef.current = true;
              inputRef.current?.focus();
            });
          }}
        >
          {speech.listening ? <MicOffIcon /> : <MicIcon />}
        </IconButton>
      )}
      <IconButton
        type="submit"
        variant={quiet && line.trim() === "" ? "secondary" : "default"}
        label={addLabel}
        disabled={disabled}
      >
        <PlusIcon />
      </IconButton>
    </form>
  );
}
