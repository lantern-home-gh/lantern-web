// on-screen-keyboard.tsx: the wall display's own keyboard: letters with shift, a page of digits and punctuation, Space,
// Backspace, Enter, and Hide, as shadcn Buttons.

// Keys never take the focus, so the field being typed into keeps it; the display surface makes each key a 56 px target.
// NOTE: the focus is kept by cancelling `mousedown`, not `pointerdown`: Safari on iOS drops a tap's click once its
// `pointerdown` is cancelled, so the keys would type nothing on an iPad (#1198, as `SuggestionStrip` found).
"use client";

import { ArrowBigUpIcon, CornerDownLeftIcon, DeleteIcon, KeyboardOffIcon } from "lucide-react";
import type { ComponentProps, MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { keyChar, type KeyPress, type KeyboardLayout } from "@/lib/keyboard-edit";
import { cn } from "@/lib/utils";

/** The keys' words for screen readers, and the page keys' text. */
export interface KeyboardLabels {
  /** The keyboard's name. */
  readonly keyboard: string;
  readonly shift: string;
  readonly backspace: string;
  readonly space: string;
  readonly enter: string;
  readonly hide: string;
  /** The key to the digits and punctuation, such as "?123". */
  readonly symbols: string;
  /** The key back to the letters, such as "ABC". */
  readonly letters: string;
}

export interface OnScreenKeyboardProps {
  readonly layout: KeyboardLayout;
  readonly page: "letters" | "symbols";
  readonly shift: boolean;
  readonly labels: KeyboardLabels;
  readonly onKey: (key: KeyPress) => void;
  readonly onShift: () => void;
  readonly onPage: (page: "letters" | "symbols") => void;
  readonly onHide: () => void;
  readonly className?: string;
}

/** A key: a Button that doesn't take the focus when pressed, nor in the tab order. */
function Key({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="outline"
      tabIndex={-1}
      onMouseDown={(event: MouseEvent<HTMLButtonElement>) => {
        // Pressing a key mustn't move the focus off the field: a cancelled mousedown moves no focus (see above).
        event.preventDefault();
      }}
      // Keys on the surface colour over the muted panel, so each reads as a key, as on a phone's keyboard.
      className={cn("h-11 min-w-0 flex-1 bg-surface px-0 text-lg font-semibold", className)}
      {...props}
    />
  );
}

/** The keyboard: a named group of rows, the special keys around the last row and along the bottom. */
export function OnScreenKeyboard({
  layout,
  page,
  shift,
  labels,
  onKey,
  onShift,
  onPage,
  onHide,
  className,
}: OnScreenKeyboardProps) {
  const rows = page === "letters" ? layout.letters : layout.symbols;
  return (
    <div
      role="group"
      aria-label={labels.keyboard}
      className={cn("flex flex-col gap-2 border-t border-border bg-surface-muted p-3", className)}
    >
      {rows.map((row, index) => {
        const last = index === rows.length - 1;
        return (
          <div key={row.join("")} className="mx-auto flex w-full max-w-5xl gap-2">
            {last && page === "letters" && (
              <Key
                aria-label={labels.shift}
                aria-pressed={shift}
                className={cn("flex-[1.5]", shift && "bg-primary text-primary-foreground")}
                onClick={onShift}
              >
                <ArrowBigUpIcon />
              </Key>
            )}
            {row.map((char) => {
              const typed = page === "letters" ? keyChar(char, shift) : char;
              return (
                <Key
                  key={char}
                  onClick={() => {
                    onKey({ kind: "char", char: typed });
                  }}
                >
                  {typed}
                </Key>
              );
            })}
            {last && (
              <Key
                aria-label={labels.backspace}
                className="flex-[1.5]"
                onClick={() => {
                  onKey({ kind: "backspace" });
                }}
              >
                <DeleteIcon />
              </Key>
            )}
          </div>
        );
      })}
      <div className="mx-auto flex w-full max-w-5xl gap-2">
        <Key
          className="flex-[1.5] text-base"
          onClick={() => {
            onPage(page === "letters" ? "symbols" : "letters");
          }}
        >
          {page === "letters" ? labels.symbols : labels.letters}
        </Key>
        <Key
          aria-label={labels.space}
          className="flex-[6]"
          onClick={() => {
            onKey({ kind: "space" });
          }}
        />
        <Key
          aria-label={labels.enter}
          className="flex-[1.5]"
          onClick={() => {
            onKey({ kind: "enter" });
          }}
        >
          <CornerDownLeftIcon />
        </Key>
        <Key aria-label={labels.hide} className="flex-[1.5]" onClick={onHide}>
          <KeyboardOffIcon />
        </Key>
      </div>
    </div>
  );
}
