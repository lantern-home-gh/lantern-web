// bill-parts-editor.tsx: a bill's categories: one category to choose, or after "Split by category" a part per
// category, each with its amount, kept adding up to the total, and room under each part for its split.

// BUD-9 (#1831), quick add's and the editor's. Its rules are bill-parts.ts's; this draws them.
"use client";

import { formatMoney, type BudgetCategoryKind, type MoneyLocale } from "@app/shared";
import { PlusIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "@/components/icon-button";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import {
  addPart,
  choosePartCategory,
  partsLeft,
  removePart,
  typePart,
  type BillPart,
} from "./bill-parts";

/** The parts editor's words. */
export interface BillPartsWords {
  /** The lone category's label. */
  readonly category: string;
  /** The parts' legend once there are several. */
  readonly categories: string;
  readonly chooseCategory: string;
  readonly partCategory: (row: number) => string;
  readonly partAmount: (row: number) => string;
  readonly removePart: (row: number) => string;
  readonly splitByCategory: string;
  /** "£10.00 left to file". */
  readonly left: (amount: string) => string;
  /** "£5.00 more than the total". */
  readonly over: (amount: string) => string;
  /** A category's kind beside its name. */
  readonly kind: (kind: BudgetCategoryKind) => string;
}

/**
 * The parts editor.
 *
 * @param props - The parts.
 * @param props.parts - The parts as edited.
 * @param props.onChange - Takes them changed.
 * @param props.total - The bill's total, or null while it doesn't read.
 * @param props.categories - The categories a part may be filed under.
 * @param props.money - The household's currency and locale.
 * @param props.newKey - A key for a part added.
 * @param props.words - Its words.
 * @param props.renderSplit - Draws a part's split under it, or nothing.
 * @param props.error - A problem to say under the parts.
 */
export function BillPartsEditor({
  parts,
  onChange,
  total,
  categories,
  money,
  newKey,
  words,
  renderSplit,
  error,
}: {
  readonly parts: readonly BillPart[];
  readonly onChange: (parts: BillPart[]) => void;
  readonly total: bigint | null;
  readonly categories: readonly {
    readonly id: string;
    readonly name: string;
    readonly kind: BudgetCategoryKind;
  }[];
  readonly money: MoneyLocale;
  readonly newKey: () => string;
  readonly words: BillPartsWords;
  readonly renderSplit?: (part: BillPart, index: number) => ReactNode;
  readonly error?: string;
}) {
  const options = [
    { value: "", label: words.chooseCategory },
    ...categories.map((category) => ({
      value: category.id,
      label: `${category.name} · ${words.kind(category.kind)}`,
    })),
  ];
  const add = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="self-start"
      onClick={() => {
        onChange(addPart(parts, newKey()));
      }}
    >
      <PlusIcon data-icon="inline-start" />
      {words.splitByCategory}
    </Button>
  );
  const [only] = parts;
  if (parts.length === 1 && only !== undefined) {
    return (
      <div className="flex flex-col gap-2">
        <SelectField
          label={words.category}
          value={only.categoryId}
          onValueChange={(categoryId) => {
            onChange(choosePartCategory(parts, only.key, categoryId));
          }}
          options={options}
          error={error}
        />
        {renderSplit?.(only, 0)}
        {add}
      </div>
    );
  }
  const left = total === null ? 0n : partsLeft(parts, total, money);
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-body font-medium">{words.categories}</legend>
      {parts.map((part, index) => (
        <div key={part.key} className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <SelectField
                label={words.partCategory(index + 1)}
                value={part.categoryId}
                onValueChange={(categoryId) => {
                  onChange(choosePartCategory(parts, part.key, categoryId));
                }}
                options={options}
              />
            </div>
            <div className="w-28">
              <TextField
                label={words.partAmount(index + 1)}
                inputMode="decimal"
                value={part.text}
                onChange={(event) => {
                  onChange(typePart(parts, part.key, event.target.value, total, money));
                }}
              />
            </div>
            <IconButton
              label={words.removePart(index + 1)}
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange(removePart(parts, part.key, total, money));
              }}
            >
              <XIcon />
            </IconButton>
          </div>
          {renderSplit?.(part, index)}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        {add}
        {left !== 0n && (
          <span aria-live="polite" className="text-caption text-member-coral-ink">
            {left > 0n
              ? words.left(formatMoney(left, money))
              : words.over(formatMoney(-left, money))}
          </span>
        )}
      </div>
      {error !== undefined && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {error}
        </p>
      )}
    </fieldset>
  );
}
