// proportions-editor.tsx: a merchant's category proportions edited as rows: a category and a percentage each, with
// what they add up to, a row added or taken away.
"use client";

import { newUuidv7 } from "@app/shared";
import { PlusIcon, XIcon } from "lucide-react";
import { IconButton } from "@/components/icon-button";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { totalOf, type ProportionRow } from "./proportions-draft";

/** The editor's words. */
export interface ProportionsWords {
  /** The group's name: "Categories". */
  readonly legend: string;
  /** With no rows: "No category: chosen each time". */
  readonly none: string;
  readonly category: (row: number) => string;
  readonly chooseCategory: string;
  readonly percent: (row: number) => string;
  readonly remove: (row: number) => string;
  readonly add: string;
  /** What the rows add up to, in percent: "Adds up to 100%", or with the rest still to give. */
  readonly total: (percent: string) => string;
}

/**
 * The proportions editor (BUD-9, #1830). Controlled: the rows come in and every change goes out; the draft's checks
 * (`proportionsProblem`) belong to whoever saves them.
 *
 * @param props - The rows and what they may be.
 * @param props.rows - The rows.
 * @param props.categories - The categories a row may choose.
 * @param props.onChange - Called with the rows after each change.
 * @param props.words - The editor's words.
 * @param props.locale - The household's locale, for the total.
 * @param props.error - A problem to say under the rows, or undefined.
 */
export function ProportionsEditor({
  rows,
  categories,
  onChange,
  words,
  locale,
  error,
}: {
  readonly rows: readonly ProportionRow[];
  readonly categories: readonly { readonly id: string; readonly name: string }[];
  readonly onChange: (rows: ProportionRow[]) => void;
  readonly words: ProportionsWords;
  readonly locale: string;
  readonly error?: string;
}) {
  const set = (index: number, patch: Partial<ProportionRow>) => {
    onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  };
  const total = new Intl.NumberFormat(locale, {
    style: "percent",
    maximumFractionDigits: 2,
  }).format(totalOf(rows) / 10_000);
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-body font-medium">{words.legend}</legend>
      {rows.length === 0 && <p className="text-caption text-text-muted">{words.none}</p>}
      {rows.map((row, index) => (
        <div key={row.key} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <SelectField
              label={words.category(index + 1)}
              value={row.categoryId}
              onValueChange={(categoryId) => {
                set(index, { categoryId });
              }}
              options={[
                { value: "", label: words.chooseCategory },
                ...categories.map((category) => ({ value: category.id, label: category.name })),
              ]}
            />
          </div>
          <div className="w-24">
            <TextField
              label={words.percent(index + 1)}
              inputMode="decimal"
              value={row.percent}
              onChange={(event) => {
                set(index, { percent: event.target.value });
              }}
            />
          </div>
          <IconButton
            label={words.remove(index + 1)}
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange(rows.filter((_, at) => at !== index));
            }}
          >
            <XIcon />
          </IconButton>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            onChange([
              ...rows,
              {
                key: newUuidv7(),
                categoryId: "",
                // A first row is the whole; another takes what's left.
                percent:
                  rows.length === 0 ? "100" : String(Math.max(0, (10_000 - totalOf(rows)) / 100)),
              },
            ]);
          }}
        >
          <PlusIcon data-icon="inline-start" />
          {words.add}
        </Button>
        {rows.length > 0 && (
          <span aria-live="polite" className="text-caption text-text-muted">
            {words.total(total)}
          </span>
        )}
      </div>
      {error !== undefined && <p className="text-caption text-member-coral-ink">{error}</p>}
    </fieldset>
  );
}
