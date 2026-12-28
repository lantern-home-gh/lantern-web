// text-field.tsx: a labelled text input with optional help text and an error, the way every form in the setup wizard
// and the settings pages asks for a value.
"use client";

import { useId, type ComponentProps } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export type TextFieldProps = Omit<
  ComponentProps<typeof Input>,
  "id" | "aria-invalid" | "aria-describedby"
> & {
  readonly label: string;
  readonly description?: string;
  /** Shown under the input and announced; also marks the input invalid. */
  readonly error?: string;
  /** The label's own classes, such as one hiding it where a table's column header names the field. */
  readonly labelClassName?: string;
};

/** Label, input, description, and error, wired together with ids so assistive technology reads them as one field. */
export function TextField({ label, description, error, labelClassName, ...input }: TextFieldProps) {
  const id = useId();
  const describedBy = [description && `${id}-description`, error && `${id}-error`]
    .filter(Boolean)
    .join(" ");
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id} className={labelClassName}>
        {label}
      </FieldLabel>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...input}
      />
      {description && <FieldDescription id={`${id}-description`}>{description}</FieldDescription>}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  );
}
