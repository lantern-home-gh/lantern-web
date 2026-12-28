// amount-input.tsx: an amount field that takes arithmetic, as a spreadsheet's cell does, and saves when it's left.
"use client";

import { amountFieldText, readAmount, type MoneyLocale } from "@app/shared";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** What a commit hands on: the amount and the arithmetic typed for it, or null once the field is emptied. */
export type AmountCommit = { readonly minor: bigint; readonly expression: string | null } | null;

/**
 * A budget amount in place (BUD-2): it shows the arithmetic typed last, or the amount; on Enter or leaving it, reads
 * what was typed in the household's separators (`readAmount`) and commits it if it changed; anything that doesn't read
 * stays, marked invalid, until it's fixed or Escape puts back what it was.
 *
 * @param props - The field.
 * @param props.label - Its accessible name, such as "Groceries, planned".
 * @param props.minor - The amount in minor units; null for none.
 * @param props.expression - The arithmetic it was typed as, if any.
 * @param props.money - The household's currency and locale.
 * @param props.onCommit - Saves a changed amount; null when emptied.
 * @param props.className - Extra classes for the input.
 */
export function AmountInput({
  label,
  minor,
  expression,
  money,
  onCommit,
  className,
}: {
  readonly label: string;
  readonly minor: bigint | null;
  readonly expression: string | null;
  readonly money: MoneyLocale;
  readonly onCommit: (value: AmountCommit) => void;
  readonly className?: string;
}) {
  const shown = expression ?? (minor === null ? "" : amountFieldText(minor, money));
  const [text, setText] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  // A new value from the server, after this field's save or another device's, replaces what's shown while it isn't
  // being typed in: the state is reset when the shown text changes (React's "adjusting state on a prop change").
  const [was, setWas] = useState(shown);
  if (shown !== was) {
    setWas(shown);
    setText(shown);
    setInvalid(false);
  }

  const commit = () => {
    if (text.trim() === shown.trim()) {
      setInvalid(false);
      return;
    }
    if (text.trim() === "") {
      setInvalid(false);
      onCommit(null);
      return;
    }
    const read = readAmount(text, money);
    setInvalid(!read.ok);
    if (read.ok && (read.minor !== minor || read.expression !== expression)) {
      onCommit({ minor: read.minor, expression: read.expression });
    }
  };

  return (
    <Input
      aria-label={label}
      aria-invalid={invalid}
      inputMode="decimal"
      value={text}
      className={cn("h-8 w-28 text-right tabular-nums", className)}
      onChange={(event) => {
        setText(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
        if (event.key === "Escape") {
          setText(shown);
          setInvalid(false);
        }
      }}
    />
  );
}
