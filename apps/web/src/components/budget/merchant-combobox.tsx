// merchant-combobox.tsx: the merchant field: a text field that searches the household's merchants, offering the one the
// typed payee names or resembles first, recent ones, and "New merchant…", chosen with the arrows and Enter or a press.

// BUD-9 (#1831): quick add, the editor, and the import preview choose a merchant with it. ARIA 1.2's combobox: the
// input owns a listbox popup and names the highlighted choice through aria-activedescendant, so the focus stays in the
// field. Enter takes the highlighted choice and asks to add in the same press, which is quick add's fast way.
"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import type { MerchantOption } from "./spend-draft";

/** The combobox's words. */
export interface MerchantComboboxWords {
  readonly label: string;
  readonly placeholder: string;
  /** "New merchant “Corner Cafe”…". */
  readonly newMerchant: (name: string) => string;
  /** A note beside a choice: why it's listed. */
  readonly suggested: string;
  readonly recent: string;
}

/**
 * The merchant combobox.
 *
 * @param props - The field.
 * @param props.value - What the field shows: what's searched for, or the chosen merchant's name.
 * @param props.onValueChange - Takes what's typed, which lets go of the merchant chosen.
 * @param props.options - The choices for what's typed (`merchantOptions`).
 * @param props.highlight - The choice Enter takes before any arrow is pressed, or null for none.
 * @param props.onChoose - Takes a choice; `submit` is true when Enter chose it, which then adds.
 * @param props.words - Its words.
 * @param props.hideLabel - Keeps the label for screen readers only.
 * @param props.labelClassName - The label's own classes otherwise, such as hiding it only where a table's header
 *   names the field.
 * @param props.className - The wrapper's classes.
 * @param props.inputRef - The input, for moving the focus to it.
 */
export function MerchantCombobox({
  value,
  onValueChange,
  options,
  highlight,
  onChoose,
  words,
  hideLabel = false,
  labelClassName,
  className,
  inputRef,
}: {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly options: readonly MerchantOption[];
  readonly highlight: number | null;
  readonly onChoose: (option: MerchantOption, submit: boolean) => void;
  readonly words: MerchantComboboxWords;
  readonly hideLabel?: boolean;
  readonly labelClassName?: string;
  readonly className?: string;
  readonly inputRef?: React.Ref<HTMLInputElement>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // The arrows' own choice, kept only for the options it was made among; otherwise the given highlight.
  const [moved, setMoved] = useState<{ index: number; among: readonly MerchantOption[] } | null>(
    null,
  );
  const active = moved?.among === options ? moved.index : highlight;
  const shown = open && options.length > 0;

  const choose = (option: MerchantOption, submit: boolean) => {
    setOpen(false);
    setMoved(null);
    onChoose(option, submit);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (options.length === 0) return;
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const from = active ?? (step === 1 ? -1 : 0);
      setMoved({ index: (from + step + options.length) % options.length, among: options });
    } else if (event.key === "Escape" && shown) {
      // Closes the list only, so a dialog around the field stays open.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Enter" && shown && active !== null) {
      const option = options[active];
      if (option === undefined) return;
      event.preventDefault();
      choose(option, true);
    }
  };

  const optionId = (index: number) => `${id}-option-${String(index)}`;
  return (
    // shadcn's Field, as TextField and DateField are, so its label lines up with theirs in a row (#1854).
    <Field className={cn("relative", className)}>
      <FieldLabel htmlFor={id} className={hideLabel ? "sr-only" : labelClassName}>
        {words.label}
      </FieldLabel>
      <Input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={shown && active !== null ? optionId(active) : undefined}
        autoComplete="off"
        placeholder={words.placeholder}
        value={value}
        onFocus={() => {
          setOpen(true);
        }}
        onBlur={() => {
          setOpen(false);
        }}
        onChange={(event) => {
          setOpen(true);
          setMoved(null);
          onValueChange(event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      <div
        id={`${id}-list`}
        role="listbox"
        aria-label={words.label}
        hidden={!shown}
        className="absolute top-full z-30 mt-1 max-h-72 w-full min-w-56 overflow-y-auto rounded-card border border-border bg-surface p-1 shadow-lg"
      >
        {options.map((option, index) => (
          // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events -- the field keeps the focus and its keys choose (aria-activedescendant)
          <div
            key={option.kind === "new" ? "new" : option.merchant.id}
            id={optionId(index)}
            role="option"
            tabIndex={-1}
            aria-selected={index === active}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-body",
              index === active && "bg-surface-muted",
            )}
            // Keeps the focus in the field, so choosing never blurs it first.
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              choose(option, false);
            }}
          >
            {option.kind === "new" ? (
              <span className="flex-1 truncate">{words.newMerchant(option.name)}</span>
            ) : (
              <>
                <span className="flex-1 truncate">{option.merchant.name}</span>
                {(option.why === "alias" || option.why === "suggested") && (
                  <span className="text-caption text-text-muted">{words.suggested}</span>
                )}
                {option.why === "recent" && (
                  <span className="text-caption text-text-muted">{words.recent}</span>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </Field>
  );
}
