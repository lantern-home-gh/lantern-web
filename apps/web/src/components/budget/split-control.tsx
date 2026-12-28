// split-control.tsx: who shares a cost and how: adult chips to split with, Equally, Amounts, or %, and each share as
// it's worked out, the odd cent to the payer.
"use client";

import {
  formatMoney,
  readAmount,
  workOutSplit,
  type MemberColor,
  type MoneyLocale,
  type SplitMode,
  type WorkedSplit,
} from "@app/shared";
import { Chip } from "@/components/chip";
import { SegmentedControl } from "@/components/segmented-control";
import { Input } from "@/components/ui/input";

/** What the control holds: who it's split with, how, and what's typed per person for Amounts or %. */
export interface SplitValue {
  readonly with: readonly string[];
  readonly mode: SplitMode;
  readonly entered: Readonly<Record<string, string>>;
}

/** An adult a cost can be split with. */
export interface SplitAdult {
  readonly id: string;
  readonly name: string;
  readonly color: MemberColor;
}

/** The words the control shows, worded by its caller. */
export interface SplitWords {
  readonly splitWith: string;
  readonly modes: Readonly<Record<SplitMode, string>>;
  readonly modeLabel: string;
  /** A person's share field's name, such as "Sam's share". */
  readonly shareOf: (name: string) => string;
  readonly payer: string;
  readonly invalid: string;
}

/**
 * Works out the split a control's value gives (BUD-4).
 *
 * @param total - The total in minor units, or null while it doesn't read.
 * @param payerId - Who paid.
 * @param value - The control's value.
 * @param money - The household's currency and locale, to read typed amounts.
 * @returns The shares, the payer's first; null with nobody to split with or no total.
 */
export function splitOf(
  total: bigint | null,
  payerId: string,
  value: SplitValue,
  money: MoneyLocale,
): WorkedSplit | null {
  if (total === null || value.with.length === 0) return null;
  const entered: Record<string, bigint | number> = {};
  for (const memberId of value.with) {
    const text = value.entered[memberId] ?? "";
    if (value.mode === "percent") {
      entered[memberId] = Number(text.replace(",", ".")) || 0;
    } else {
      const read = readAmount(text, money);
      entered[memberId] = read.ok ? read.minor : 0n;
    }
  }
  return workOutSplit(total, payerId, value.with, value.mode, entered);
}

/**
 * The split section of the transaction editor (SPEC Section 8.14): an adult chip per other adult, the mode once anyone
 * is chosen, a field per person for Amounts or %, and every share as worked out, the payer's first.
 *
 * @param props - The control.
 * @param props.total - The total in minor units, or null while it doesn't read.
 * @param props.payerId - Who paid, who takes the rest.
 * @param props.adults - The household's other active adults.
 * @param props.value - Who it's split with, how, and what's typed.
 * @param props.onChange - Takes the new value.
 * @param props.money - The household's currency and locale.
 * @param props.words - The control's words.
 */
export function SplitControl({
  total,
  payerId,
  adults,
  value,
  onChange,
  money,
  words,
}: {
  readonly total: bigint | null;
  readonly payerId: string;
  readonly adults: readonly SplitAdult[];
  readonly value: SplitValue;
  readonly onChange: (value: SplitValue) => void;
  readonly money: MoneyLocale;
  readonly words: SplitWords;
}) {
  const split = splitOf(total, payerId, value, money);
  const nameOf = (id: string) =>
    id === payerId ? words.payer : (adults.find((adult) => adult.id === id)?.name ?? "");
  return (
    <div className="flex flex-col gap-3">
      <span className="text-caption font-semibold text-text-muted">{words.splitWith}</span>
      <div className="flex flex-wrap gap-2">
        {adults.map((adult) => (
          <Chip
            key={adult.id}
            color={adult.color}
            pressed={value.with.includes(adult.id)}
            onPressedChange={(pressed) => {
              onChange({
                ...value,
                with: pressed
                  ? [...value.with, adult.id]
                  : value.with.filter((id) => id !== adult.id),
              });
            }}
          >
            {adult.name}
          </Chip>
        ))}
      </div>
      {value.with.length > 0 && (
        <>
          <SegmentedControl
            label={words.modeLabel}
            size="sm"
            value={value.mode}
            onValueChange={(mode) => {
              onChange({ ...value, mode });
            }}
            options={(["equal", "amounts", "percent"] as const).map((mode) => ({
              value: mode,
              label: words.modes[mode],
            }))}
          />
          {value.mode !== "equal" &&
            value.with.map((memberId) => (
              <label key={memberId} className="flex items-center justify-between gap-3 text-body">
                <span>{nameOf(memberId)}</span>
                <Input
                  aria-label={words.shareOf(nameOf(memberId))}
                  inputMode="decimal"
                  className="h-8 w-28 text-right tabular-nums"
                  value={value.entered[memberId] ?? ""}
                  onChange={(event) => {
                    onChange({
                      ...value,
                      entered: { ...value.entered, [memberId]: event.target.value },
                    });
                  }}
                />
              </label>
            ))}
          {split !== null && (
            <ul aria-live="polite" className="flex flex-col gap-1 text-body">
              {split.parts.map((part) => (
                <li key={part.memberId} className="flex justify-between gap-3">
                  <span>{nameOf(part.memberId)}</span>
                  <span className="tabular-nums font-semibold">
                    {formatMoney(part.amount, money)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {split?.valid === false && (
            <p role="alert" className="text-caption text-member-coral-ink">
              {words.invalid}
            </p>
          )}
        </>
      )}
    </div>
  );
}
