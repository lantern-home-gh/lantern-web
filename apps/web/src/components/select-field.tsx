// select-field.tsx: a labelled native select, styled like Input. Native, because the platform's picker is the most
// usable control for long lists (time zones) on phones and displays alike, and screen readers know it.
"use client";

import { ChevronDownIcon } from "lucide-react";
import { useId, type ComponentProps } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { cn } from "@/lib/utils";

export interface SelectOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
}

export type SelectFieldProps<Value extends string> = Omit<
  ComponentProps<"select">,
  "id" | "aria-invalid" | "aria-describedby" | "value" | "onChange" | "children"
> & {
  readonly label: string;
  /**
   * Keeps the label for screen readers only, for a select in a row that already says what it is for: the select's
   * `aria-label`, with no label element.
   */
  readonly hideLabel?: boolean;
  readonly description?: string;
  /** Shown under the select and announced; also marks it invalid. */
  readonly error?: string;
  readonly value: Value;
  readonly onValueChange: (value: Value) => void;
  readonly options: readonly SelectOption<Value>[];
};

/** Label, select, description, and error, wired together with ids, in the same pill shape as a text field's Input. */
export function SelectField<Value extends string>({
  label,
  hideLabel = false,
  description,
  error,
  value,
  onValueChange,
  options,
  className,
  ...select
}: SelectFieldProps<Value>) {
  const id = useId();
  const describedBy = [description && `${id}-description`, error && `${id}-error`]
    .filter(Boolean)
    .join(" ");
  return (
    <Field data-invalid={error ? true : undefined}>
      {/* NOTE: a hidden label is the select's aria-label, not an sr-only label. Field gives an sr-only child
          `width: auto`, so it was as wide as its text, and a long one stretched a phone's page past the screen. */}
      {!hideLabel && <FieldLabel htmlFor={id}>{label}</FieldLabel>}
      <div className="relative">
        <select
          id={id}
          aria-label={hideLabel ? label : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          value={value}
          onChange={(event) => {
            onValueChange(event.target.value as Value);
          }}
          data-slot="touch"
          className={cn(
            "h-9 w-full min-w-0 appearance-none rounded-4xl border border-input bg-input/30 py-1 pr-9 pl-3 text-base text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 md:text-sm dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
            className,
          )}
          {...select}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDownIcon
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
      </div>
      {description && <FieldDescription id={`${id}-description`}>{description}</FieldDescription>}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  );
}
