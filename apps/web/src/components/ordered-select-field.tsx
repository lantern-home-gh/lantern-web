// ordered-select-field.tsx: a labelled select whose list keeps its order on every device, for short lists read in order
// such as a week's days: shadcn's Select, since iOS lists a native select's options bottom-up when its menu opens above.
"use client";

import { useId } from "react";
import type { SelectOption } from "@/components/select-field";
import { Field, FieldTitle } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface OrderedSelectFieldProps<Value extends string> {
  readonly label: string;
  readonly value: Value;
  readonly onValueChange: (value: Value) => void;
  /** The choices, in the order the list shows them, top to bottom. */
  readonly options: readonly SelectOption<Value>[];
  readonly disabled?: boolean;
  readonly className?: string;
}

/**
 * A label and a select in the pill shape of a text field, like `SelectField`, whose list the page draws itself, in the
 * options' order, below the field or above it where there's no room below. A native select on iOS shows its options in
 * the system's menu, which lists them bottom-up when it opens above the field, the first nearest the finger, so a week
 * low on the screen read Sunday to Monday. `SelectField` stays native for long lists, such as time zones, which the
 * platform's picker scrolls best.
 *
 * The trigger is a combobox named by the label, its text the chosen option's label, as the ARIA pattern's select-only
 * combobox is; the arrow keys and typing move through the list once it's open.
 *
 * @returns The field.
 */
export function OrderedSelectField<Value extends string>({
  label,
  value,
  onValueChange,
  options,
  disabled,
  className,
}: OrderedSelectFieldProps<Value>) {
  const labelId = useId();
  return (
    <Field className={className}>
      {/* Not a <label>: a press on it would open the list. The trigger takes its name from it instead. */}
      <FieldTitle id={labelId} className="leading-snug">
        {label}
      </FieldTitle>
      <Select
        value={value}
        onValueChange={(next: unknown) => {
          if (typeof next === "string" && next !== value) onValueChange(next as Value);
        }}
        items={options}
        disabled={disabled}
      >
        {/* As wide as its column, and 16 px type below md, as every field there has (docs/design.md, Rules). */}
        <SelectTrigger aria-labelledby={labelId} className="w-full text-base md:text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
