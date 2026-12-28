// date-field.tsx: a labelled date field.

// The platform's own date entry, which phones turn into their native picker, and a button that opens shadcn's Calendar
// for a large month grid, which SPEC Section 8.4 asks for on the display instead of a small native picker.
"use client";

import { Temporal } from "@app/shared";
import { CalendarIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";
import { DayGrid } from "@/components/day-grid";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface DateFieldProps {
  readonly label: string;
  /** An ISO date (`2026-10-17`), or empty. */
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  /** The household's first day of the week: 0 Sunday to 6 Saturday. */
  readonly weekStart: number;
  readonly locale: string;
  /** Names the button that opens the grid. */
  readonly pickLabel: string;
  readonly error?: string;
  /**
   * Names a button that empties the field, shown while it holds a date; without it there is none. iPad Safari's own
   * date entry can't be emptied once set.
   */
  readonly clearLabel?: string;
  /** The label's own classes, such as one hiding it where a table's column header names the field. */
  readonly labelClassName?: string;
}

/** The field: a date input with a calendar button inside its border. */
export function DateField({
  label,
  value,
  onValueChange,
  weekStart,
  locale,
  pickLabel,
  error,
  clearLabel,
  labelClassName,
}: DateFieldProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const selected = parseDate(value);
  return (
    <Field data-invalid={error === undefined ? undefined : true}>
      <FieldLabel htmlFor={id} className={labelClassName}>
        {label}
      </FieldLabel>
      <InputGroup>
        <InputGroupInput
          id={id}
          type="date"
          value={value}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={error === undefined ? undefined : `${id}-error`}
          onChange={(event) => {
            onValueChange(event.target.value);
          }}
          // The calendar button replaces the browser's own icon; tapping the field still opens a phone's picker.
          // min-w-0 and no native appearance let two fields share a row: iPad Safari otherwise keeps a date input at
          // its own width, past its column.
          className="min-w-0 appearance-none text-left [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-date-and-time-value]:text-left"
        />
        <InputGroupAddon align="inline-end">
          {clearLabel !== undefined && value !== "" && (
            <InputGroupButton
              size="icon-xs"
              aria-label={clearLabel}
              onClick={() => {
                onValueChange("");
              }}
            >
              <XIcon />
            </InputGroupButton>
          )}
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger render={<InputGroupButton size="icon-xs" aria-label={pickLabel} />}>
              <CalendarIcon />
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="end">
              <DayGrid
                selected={selected}
                weekStart={weekStart}
                locale={locale}
                onSelect={(day) => {
                  onValueChange(day.toString());
                  setOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
        </InputGroupAddon>
      </InputGroup>
      {error !== undefined && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  );
}

/**
 * The field's value as a date, if it is one.
 *
 * @param value - The input's text.
 * @returns The date, or `null` when the field is empty or half-typed.
 */
function parseDate(value: string): Temporal.PlainDate | null {
  try {
    return Temporal.PlainDate.from(value);
  } catch {
    return null;
  }
}
